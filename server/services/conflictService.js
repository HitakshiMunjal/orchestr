const { EventBooking, ACTIVE_HOLD_STATUSES } = require("../models/EventBooking");
const Resource = require("../models/Resource");

const STATUS_LABELS = {
  PENDING_INCHARGE: "pending approval",
  PENDING_OSA_DEAN: "pending final approval",
  APPROVED_OPEN: "confirmed",
};

function fmtSlotTime(date) {
  if (!date) return "";
  return new Date(date).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

function idStr(ref) {
  if (!ref) return "";
  return String(typeof ref === "object" && ref._id ? ref._id : ref);
}

/**
 * Extracts how many units of a specific equipment resource a booking reserves.
 * Supports both `equipmentRequests` (quantity-aware) and legacy `equipmentIds` (defaults to 1).
 */
function getBookingEquipmentQuantity(booking, resourceIdStr) {
  if (Array.isArray(booking.equipmentRequests) && booking.equipmentRequests.length > 0) {
    let total = 0;
    for (const item of booking.equipmentRequests) {
      if (idStr(item.resourceId) === resourceIdStr) {
        total += Number(item.quantity) || 1;
      }
    }
    return total;
  }

  if (Array.isArray(booking.equipmentIds) && booking.equipmentIds.length > 0) {
    const hasItem = booking.equipmentIds.some((id) => idStr(id) === resourceIdStr);
    return hasItem ? 1 : 0;
  }

  return 0;
}

/**
 * Sweep-line calculation of the peak concurrent units reserved for a given equipment
 * item during [windowStart, windowEnd).
 * Ties at the exact same timestamp process releases (-qty) before acquisitions (+qty)
 * so back-to-back slots do not double-count.
 */
function computePeakEquipmentReserved(overlappingBookings, resourceIdStr, windowStart, windowEnd) {
  const startMs = new Date(windowStart).getTime();
  const endMs = new Date(windowEnd).getTime();
  const events = [];
  const contributingBookings = [];

  for (const booking of overlappingBookings) {
    const qty = getBookingEquipmentQuantity(booking, resourceIdStr);
    if (qty <= 0) continue;

    const bStart = Math.max(new Date(booking.startTime).getTime(), startMs);
    const bEnd = Math.min(new Date(booking.bufferEndTime).getTime(), endMs);
    if (bEnd <= bStart) continue;

    events.push({ time: bStart, delta: qty });
    events.push({ time: bEnd, delta: -qty });
    contributingBookings.push({
      bookingId: booking._id,
      title: booking.title,
      clubName: booking.clubName,
      status: booking.status,
      quantity: qty,
    });
  }

  events.sort((a, b) => a.time - b.time || a.delta - b.delta);

  let current = 0;
  let peak = 0;
  for (const ev of events) {
    current += ev.delta;
    if (current > peak) peak = current;
  }

  return { peak, contributingBookings };
}

/**
 * Normalizes equipmentRequests / legacy equipmentIds into a deduplicated array
 * of `{ resourceId: string, quantity: number }`.
 */
function normalizeEquipmentRequests({ equipmentRequests = [], equipmentIds = [] }) {
  const byId = new Map();

  if (Array.isArray(equipmentRequests) && equipmentRequests.length > 0) {
    for (const item of equipmentRequests) {
      if (!item || !item.resourceId) continue;
      const key = String(item.resourceId);
      const qty = Number(item.quantity);
      byId.set(key, (byId.get(key) || 0) + qty);
    }
  } else if (Array.isArray(equipmentIds) && equipmentIds.length > 0) {
    for (const eqId of equipmentIds) {
      if (!eqId) continue;
      const key = String(eqId);
      byId.set(key, (byId.get(key) || 0) + 1);
    }
  }

  return Array.from(byId.entries()).map(([resourceId, quantity]) => ({
    resourceId,
    quantity,
  }));
}

/**
 * Checks whether:
 * 1) The requested venue has an overlapping active hold (exclusive lock), OR
 * 2) Any requested equipment item would exceed its total stock (capacity) during
 *    [startTime, bufferEndTime) across overlapping active holds.
 *
 * Returns `null` when conflict-free, or a structured conflict descriptor object.
 */
async function checkResourceConflicts({
  venueId,
  equipmentRequests = [],
  equipmentIds = [],
  startTime,
  bufferEndTime,
  excludeBookingId = null,
  session = null,
}) {
  const baseOverlapQuery = {
    status: { $in: ACTIVE_HOLD_STATUSES },
    startTime: { $lt: bufferEndTime },
    bufferEndTime: { $gt: startTime },
  };
  if (excludeBookingId) {
    baseOverlapQuery._id = { $ne: excludeBookingId };
  }

  // 1. Venue exclusive lock check
  const conflictingVenueBooking = await EventBooking.findOne({
    ...baseOverlapQuery,
    venueId,
  })
    .populate("venueId", "name")
    .session(session);

  if (conflictingVenueBooking) {
    const isConfirmed = conflictingVenueBooking.status === "APPROVED_OPEN";
    const statusText = STATUS_LABELS[conflictingVenueBooking.status] || "reserved";
    const venueName = conflictingVenueBooking.venueId?.name || "this venue";
    const nextStart = fmtSlotTime(conflictingVenueBooking.bufferEndTime);
    const bufMins = conflictingVenueBooking.bufferMinutes ?? 15;
    return {
      type: "venue",
      booking: conflictingVenueBooking,
      conflictingBookingId: conflictingVenueBooking._id,
      bufferEndTime: conflictingVenueBooking.bufferEndTime,
      message: isConfirmed
        ? `${venueName} is already confirmed for "${conflictingVenueBooking.title}" (${conflictingVenueBooking.clubName}) until ${nextStart} (including ${bufMins}m turnaround gap).`
        : `${venueName} is provisionally held for "${conflictingVenueBooking.title}" (${conflictingVenueBooking.clubName}, ${statusText}) until ${nextStart} — if rejected, this slot will reopen.`,
    };
  }

  // 2. Quantity-aware equipment pool check
  const normalizedRequests = normalizeEquipmentRequests({ equipmentRequests, equipmentIds });
  if (normalizedRequests.length === 0) {
    return null;
  }

  const reqIds = normalizedRequests.map((r) => r.resourceId);

  const [equipmentDocs, overlappingEquipmentBookings] = await Promise.all([
    Resource.find({ _id: { $in: reqIds }, type: "equipment" })
      .select("name capacity")
      .session(session)
      .lean(),
    EventBooking.find({
      ...baseOverlapQuery,
      $or: [
        { "equipmentRequests.resourceId": { $in: reqIds } },
        { equipmentIds: { $in: reqIds } },
      ],
    })
      .select("title clubName status startTime bufferEndTime equipmentRequests equipmentIds")
      .session(session)
      .lean(),
  ]);

  const resourceMap = new Map(equipmentDocs.map((doc) => [String(doc._id), doc]));

  for (const reqItem of normalizedRequests) {
    const resource = resourceMap.get(reqItem.resourceId);
    if (!resource) continue;

    const { peak, contributingBookings } = computePeakEquipmentReserved(
      overlappingEquipmentBookings,
      reqItem.resourceId,
      startTime,
      bufferEndTime
    );

    const available = Math.max(0, resource.capacity - peak);
    if (reqItem.quantity > available) {
      const holders = contributingBookings
        .slice(0, 2)
        .map((b) => `"${b.title}" (${b.quantity})`)
        .join(", ");
      const holderNote = holders ? ` — currently reserved by ${holders}` : "";

      return {
        type: "equipment",
        resourceId: reqItem.resourceId,
        resourceName: resource.name,
        capacity: resource.capacity,
        peakReserved: peak,
        available,
        requestedQuantity: reqItem.quantity,
        conflictingBookingId: contributingBookings[0]?.bookingId || null,
        message: `Insufficient "${resource.name}" units for this time slot: requested ${reqItem.quantity}, but only ${available} of ${resource.capacity} available${holderNote}.`,
      };
    }
  }

  return null;
}

/**
 * Computes live peak-reserved and remaining available units for all active equipment
 * items within [startTime, bufferEndTime).
 */
async function getEquipmentAvailability({ startTime, bufferEndTime, excludeBookingId = null }) {
  const equipmentDocs = await Resource.find({ type: "equipment", isActive: true })
    .select("name building capacity")
    .sort({ capacity: -1, name: 1 })
    .lean();

  if (equipmentDocs.length === 0) return [];

  const eqIds = equipmentDocs.map((e) => e._id);
  const query = {
    status: { $in: ACTIVE_HOLD_STATUSES },
    startTime: { $lt: bufferEndTime },
    bufferEndTime: { $gt: startTime },
    $or: [
      { "equipmentRequests.resourceId": { $in: eqIds } },
      { equipmentIds: { $in: eqIds } },
    ],
  };
  if (excludeBookingId) {
    query._id = { $ne: excludeBookingId };
  }

  const overlappingBookings = await EventBooking.find(query)
    .select("title clubName status startTime bufferEndTime equipmentRequests equipmentIds")
    .lean();

  return equipmentDocs.map((eq) => {
    const { peak } = computePeakEquipmentReserved(
      overlappingBookings,
      String(eq._id),
      startTime,
      bufferEndTime
    );
    return {
      resourceId: eq._id,
      name: eq.name,
      building: eq.building,
      capacity: eq.capacity,
      reserved: peak,
      available: Math.max(0, eq.capacity - peak),
    };
  });
}

module.exports = {
  checkResourceConflicts,
  getEquipmentAvailability,
  normalizeEquipmentRequests,
  computePeakEquipmentReserved,
  getBookingEquipmentQuantity,
};
