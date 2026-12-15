import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarPlus,
  Building2,
  Clock,
  ShieldAlert,
  Minus,
  Plus,
  CheckCircle2,
  CalendarDays,
} from "lucide-react";
import { useToast } from "../../context/ToastContext";
import api, { errMsg } from "../../api/client";
import { PageHeader, Select, Spinner } from "../../components/ui";
import { toLocalInput, fmtDateTime, fmtTime } from "../../utils/format";

export default function NewBooking() {
  const toast = useToast();
  const navigate = useNavigate();

  const [venues, setVenues] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [availabilityMap, setAvailabilityMap] = useState({});
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [venueSchedule, setVenueSchedule] = useState([]);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [conflictError, setConflictError] = useState(null);
  const [conflictNextStart, setConflictNextStart] = useState(null);

  // Form State
  const now = new Date();
  const defaultStart = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  defaultStart.setHours(14, 0, 0, 0);
  const defaultEnd = new Date(defaultStart.getTime() + 2 * 60 * 60 * 1000);

  const [form, setForm] = useState({
    title: "",
    clubName: "Developer Student Club",
    description: "",
    venueId: "",
    equipmentQuantities: {},
    startTime: toLocalInput(defaultStart),
    endTime: toLocalInput(defaultEnd),
    requestedSeats: 50,
    bufferMinutes: 15,
  });

  useEffect(() => {
    async function loadResources() {
      try {
        setLoading(true);
        const [vRes, eRes] = await Promise.all([
          api.get("/resources?type=venue"),
          api.get("/resources?type=equipment"),
        ]);
        const venueList = vRes.data.resources || [];
        setVenues(venueList);
        setEquipment(eRes.data.resources || []);
        if (venueList.length > 0) {
          setForm((f) => ({
            ...f,
            venueId: venueList[0]._id,
            requestedSeats: Math.min(f.requestedSeats, venueList[0].capacity),
          }));
        }
      } catch (err) {
        toast.error(errMsg(err));
      } finally {
        setLoading(false);
      }
    }
    loadResources();
  }, []);

  // Live buffer computation
  const startDate = new Date(form.startTime);
  const endDate = new Date(form.endTime);
  const validRange =
    !Number.isNaN(startDate.getTime()) &&
    !Number.isNaN(endDate.getTime()) &&
    endDate > startDate;
  const bufferEndDate = !Number.isNaN(endDate.getTime())
    ? new Date(endDate.getTime() + form.bufferMinutes * 60 * 1000)
    : null;

  const scheduleDateKey =
    typeof form.startTime === "string" && form.startTime.length >= 10
      ? form.startTime.slice(0, 10)
      : "";

  const scheduleDayStart = scheduleDateKey
    ? (() => {
        const [y, m, d] = scheduleDateKey.split("-").map(Number);
        return new Date(y, m - 1, d, 0, 0, 0, 0);
      })()
    : null;

  // Fetch booked slots for the selected venue + date so organizers see free windows visually
  useEffect(() => {
    if (!form.venueId || !scheduleDayStart || Number.isNaN(scheduleDayStart.getTime())) {
      setVenueSchedule([]);
      return;
    }

    let cancelled = false;
    const dayEnd = new Date(
      scheduleDayStart.getFullYear(),
      scheduleDayStart.getMonth(),
      scheduleDayStart.getDate(),
      23,
      59,
      59,
      999
    );

    async function loadSchedule() {
      try {
        setLoadingSchedule(true);
        const res = await api.get(`/resources/${form.venueId}/schedule`, {
          params: {
            dayStart: scheduleDayStart.toISOString(),
            dayEnd: dayEnd.toISOString(),
          },
        });
        if (!cancelled) {
          setVenueSchedule(res.data.bookings || []);
        }
      } catch {
        if (!cancelled) setVenueSchedule([]);
      } finally {
        if (!cancelled) setLoadingSchedule(false);
      }
    }

    loadSchedule();
    return () => {
      cancelled = true;
    };
  }, [form.venueId, scheduleDateKey]);

  const liveVenueConflict =
    validRange && bufferEndDate
      ? venueSchedule.find(
          (b) =>
            new Date(b.startTime) < bufferEndDate &&
            new Date(b.bufferEndTime) > startDate
        ) || null
      : null;

  function snapStartTo(nextStartISO) {
    const nextStart = new Date(nextStartISO);
    if (Number.isNaN(nextStart.getTime())) return;
    const durationMs =
      validRange && endDate > startDate
        ? endDate.getTime() - startDate.getTime()
        : 2 * 60 * 60 * 1000;
    const nextEnd = new Date(nextStart.getTime() + durationMs);
    setConflictError(null);
    setConflictNextStart(null);
    setForm((f) => ({
      ...f,
      startTime: toLocalInput(nextStart),
      endTime: toLocalInput(nextEnd),
    }));
  }

  // Fetch live slot-specific equipment availability whenever the time window changes
  useEffect(() => {
    if (!validRange) {
      setAvailabilityMap({});
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        setLoadingAvailability(true);
        const res = await api.get("/resources/availability", {
          params: {
            startTime: startDate.toISOString(),
            endTime: endDate.toISOString(),
            bufferMinutes: form.bufferMinutes,
          },
        });
        if (cancelled) return;
        const map = {};
        for (const item of res.data.availability || []) {
          map[item.resourceId] = item;
        }
        setAvailabilityMap(map);
      } catch {
        if (!cancelled) setAvailabilityMap({});
      } finally {
        if (!cancelled) setLoadingAvailability(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.startTime, form.endTime, form.bufferMinutes]);

  const selectedVenue = venues.find((v) => v._id === form.venueId);

  function setEquipmentQty(eq, nextQty) {
    const slotAvail = availabilityMap[eq._id];
    const maxAllowed = slotAvail ? slotAvail.available : eq.capacity;
    const clamped = Math.max(0, Math.min(nextQty, maxAllowed));

    setForm((f) => {
      const updated = { ...f.equipmentQuantities };
      if (clamped <= 0) {
        delete updated[eq._id];
      } else {
        updated[eq._id] = clamped;
      }
      return { ...f, equipmentQuantities: updated };
    });
  }

  const selectedEquipmentEntries = Object.entries(form.equipmentQuantities).filter(
    ([, qty]) => qty > 0
  );
  const totalSelectedUnits = selectedEquipmentEntries.reduce((sum, [, qty]) => sum + qty, 0);

  async function handleSubmit(e) {
    e.preventDefault();
    setConflictError(null);
    setConflictNextStart(null);

    if (selectedVenue && form.requestedSeats > selectedVenue.capacity) {
      toast.error(
        `Requested seats (${form.requestedSeats}) cannot exceed venue capacity (${selectedVenue.capacity})`
      );
      return;
    }

    if (!validRange) {
      toast.error("Event end time must be after start time");
      return;
    }

    // Client-side guard against exceeding known slot availability
    for (const [resourceId, quantity] of selectedEquipmentEntries) {
      const eq = equipment.find((item) => item._id === resourceId);
      const slotAvail = availabilityMap[resourceId];
      const maxAllowed = slotAvail ? slotAvail.available : eq?.capacity ?? quantity;
      if (quantity > maxAllowed) {
        toast.error(
          `Only ${maxAllowed} unit(s) of "${eq?.name || "equipment"}" available for this time slot`
        );
        return;
      }
    }

    const equipmentRequests = selectedEquipmentEntries.map(([resourceId, quantity]) => ({
      resourceId,
      quantity,
    }));

    setSubmitting(true);
    try {
      await api.post("/bookings", {
        title: form.title,
        clubName: form.clubName,
        description: form.description,
        venueId: form.venueId,
        equipmentRequests,
        startTime: startDate.toISOString(),
        endTime: endDate.toISOString(),
        requestedSeats: Number(form.requestedSeats),
        bufferMinutes: Number(form.bufferMinutes),
      });
      toast.success(
        `Provisional hold locked! Event submitted for In-Charge approval.`
      );
      navigate("/my-events");
    } catch (err) {
      const message = errMsg(err);
      if (err.response?.status === 409) {
        setConflictError(message);
        setConflictNextStart(err.response?.data?.bufferEndTime || null);
      } else {
        toast.error(message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto">
      <PageHeader
        eyebrow="Venue Reservations"
        title="Book Venue & Equipment"
        subtitle="Request campus spaces and variable equipment quantities for your club's upcoming events."
      />

      {conflictError && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 shrink-0 text-rose-400 mt-0.5" />
          <div>
            <h4 className="font-bold text-sm">Slot Unavailable</h4>
            <p className="text-xs text-rose-200 mt-1 leading-relaxed">{conflictError}</p>
            {conflictNextStart ? (
              <p className="text-xs text-teal-200 font-semibold mt-2">
                Earliest next start for this venue: {fmtDateTime(conflictNextStart)}
              </p>
            ) : (
              <p className="text-[11px] text-rose-300/80 mt-2">
                Pick an alternate time, choose a different venue, or lower requested equipment units.
              </p>
            )}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Basic Event Info */}
        <div className="glass p-6 space-y-4">
          <h3 className="font-bold text-white text-base">1. Event & Club Details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Event Title</label>
              <input
                className="input"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Annual Tech Symposium & Hackathon"
              />
            </div>
            <div>
              <label className="label">Host Club / Chapter</label>
              <input
                className="input"
                required
                value={form.clubName}
                onChange={(e) => setForm({ ...form, clubName: e.target.value })}
                placeholder="e.g. IEEE Student Branch"
              />
            </div>
          </div>

          <div>
            <label className="label">Description & Agenda</label>
            <textarea
              rows={3}
              className="input resize-none"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Outline the event objectives, guest speakers, and schedule..."
            />
          </div>
        </div>

        {/* Venue & Capacity */}
        <div className="glass p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-white text-base">2. Venue & Seat Allotment</h3>
            {selectedVenue && (
              <span className="text-xs text-teal-300 font-semibold">
                Venue Max: {selectedVenue.capacity} physical seats
              </span>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Select Campus Venue</label>
              <Select
                value={form.venueId}
                placeholder="Choose a campus venue..."
                onChange={(newVenueId) => {
                  const v = venues.find((item) => item._id === newVenueId);
                  setForm({
                    ...form,
                    venueId: newVenueId,
                    requestedSeats: v
                      ? Math.min(form.requestedSeats, v.capacity)
                      : form.requestedSeats,
                  });
                }}
                options={venues.map((v) => ({
                  value: v._id,
                  label: v.name,
                  sublabel: v.building,
                  badge: `${v.capacity} seats`,
                  icon: Building2,
                }))}
              />
            </div>

            <div>
              <label className="label">Requested Seat Capacity</label>
              <input
                type="number"
                min="1"
                max={selectedVenue?.capacity || 500}
                className="input"
                required
                value={form.requestedSeats}
                onChange={(e) =>
                  setForm({ ...form, requestedSeats: Number(e.target.value) })
                }
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Strictly capped at venue capacity ({selectedVenue?.capacity || 0} seats).
              </p>
            </div>
          </div>

          {/* Quantity-Aware Equipment Selector */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <label className="label mb-0">Required AV / Lab Equipment</label>
              <span className="text-[11px] text-slate-400">
                {loadingAvailability
                  ? "Checking live stock for slot..."
                  : selectedEquipmentEntries.length > 0
                  ? `${selectedEquipmentEntries.length} item(s) · ${totalSelectedUnits} unit(s) selected`
                  : "Pick exact units needed — remaining stock stays free for other clubs"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {equipment.map((eq) => {
                const qty = form.equipmentQuantities[eq._id] || 0;
                const slotAvail = availabilityMap[eq._id];
                const available = slotAvail ? slotAvail.available : eq.capacity;
                const selected = qty > 0;
                const exceedsSlot = qty > available;
                const soldOut = available === 0;

                return (
                  <div
                    key={eq._id}
                    onClick={() => {
                      if (!selected && !soldOut) setEquipmentQty(eq, 1);
                    }}
                    className={`p-3.5 rounded-xl border text-left text-xs transition flex flex-col justify-between gap-3 ${
                      exceedsSlot
                        ? "border-rose-400/60 bg-rose-500/10 text-white"
                        : selected
                        ? "border-teal-300/60 bg-teal-400/10 text-white"
                        : soldOut
                        ? "border-white/[0.06] bg-ink-900/40 text-slate-500 opacity-70"
                        : "border-white/[0.08] bg-ink-900/60 text-slate-400 hover:border-white/20 cursor-pointer"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-slate-100 leading-snug">
                          {eq.name}
                        </span>
                        {selected && (
                          <span className="shrink-0 rounded-md bg-teal-400/20 px-1.5 py-0.5 text-[10.5px] font-bold text-teal-200">
                            ×{qty}
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-400 mt-1">
                        {eq.building} ·{" "}
                        <span
                          className={
                            soldOut
                              ? "text-rose-300 font-semibold"
                              : slotAvail && slotAvail.reserved > 0
                              ? "text-amber-300 font-semibold"
                              : "text-teal-300/90"
                          }
                        >
                          {available} of {eq.capacity} available
                        </span>
                      </p>
                      {exceedsSlot && (
                        <p className="text-[10.5px] text-rose-300 font-semibold mt-1">
                          Exceeds slot availability (max {available})
                        </p>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-between pt-2 border-t border-white/[0.06]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[10.5px] uppercase tracking-wider text-slate-500 font-semibold">
                        Units
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Decrease ${eq.name} quantity`}
                          disabled={qty <= 0}
                          onClick={() => setEquipmentQty(eq, qty - 1)}
                          className="h-7 w-7 rounded-lg border border-white/10 bg-ink-950/80 flex items-center justify-center text-slate-200 hover:border-white/30 disabled:opacity-35 disabled:cursor-not-allowed transition"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-7 text-center font-bold text-sm text-white tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${eq.name} quantity`}
                          disabled={qty >= available}
                          onClick={() => setEquipmentQty(eq, qty + 1)}
                          className="h-7 w-7 rounded-lg border border-white/10 bg-ink-950/80 flex items-center justify-center text-slate-200 hover:border-teal-300/50 disabled:opacity-35 disabled:cursor-not-allowed transition"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Schedule & Day Availability */}
        <div className="glass p-6 space-y-4">
          <h3 className="font-bold text-white text-base">3. Date &amp; Time</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Start Time</label>
              <input
                type="datetime-local"
                className="input"
                required
                value={form.startTime}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
              />
            </div>

            <div>
              <label className="label">End Time</label>
              <input
                type="datetime-local"
                className="input"
                required
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
              />
            </div>
          </div>

          {/* Minimal Booked Slots Chips */}
          {selectedVenue && scheduleDayStart && (
            <div className="space-y-2.5">
              {loadingSchedule ? (
                <p className="text-xs text-slate-500">Checking availability...</p>
              ) : venueSchedule.length === 0 ? (
                <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-400/25">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {selectedVenue.name} is free all day on{" "}
                  {scheduleDayStart.toLocaleDateString("en-IN", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs text-slate-400">
                    <CalendarDays className="h-3.5 w-3.5 text-teal-300" />
                    <span>
                      Occupied / held in{" "}
                      <span className="font-medium text-slate-200">{selectedVenue.name}</span> on{" "}
                      {scheduleDayStart.toLocaleDateString("en-IN", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                      })}
                      :
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {venueSchedule.map((b) => {
                      const isConfirmed = b.status === "APPROVED_OPEN";
                      const isClashing = liveVenueConflict?._id === b._id;
                      return (
                        <button
                          key={b._id}
                          type="button"
                          onClick={() => snapStartTo(b.bufferEndTime)}
                          title={`Click to set start time to ${fmtTime(b.bufferEndTime)}`}
                          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition ${
                            isClashing
                              ? "border-rose-400/50 bg-rose-500/15 text-rose-100"
                              : "border-white/10 bg-ink-900/80 text-slate-200 hover:border-teal-300/40"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isClashing
                                ? "bg-rose-400"
                                : isConfirmed
                                ? "bg-teal-300"
                                : "bg-amber-300"
                            }`}
                          />
                          <span className="font-semibold text-white">
                            {fmtTime(b.startTime)} – {fmtTime(b.bufferEndTime)}
                          </span>
                          <span className="text-slate-400">· {b.title}</span>
                          {!isConfirmed && (
                            <span className="text-[10.5px] font-medium text-amber-300">
                              (Pending)
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {liveVenueConflict && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs">
                  <span className="text-rose-200">
                    {liveVenueConflict.status === "APPROVED_OPEN" ? (
                      <>
                        Confirmed for{" "}
                        <span className="font-semibold text-white">{liveVenueConflict.title}</span>{" "}
                        until {fmtTime(liveVenueConflict.bufferEndTime)}.
                      </>
                    ) : (
                      <>
                        Provisionally held by{" "}
                        <span className="font-semibold text-white">{liveVenueConflict.title}</span>{" "}
                        (pending approval) until {fmtTime(liveVenueConflict.bufferEndTime)} — if
                        rejected, this slot will reopen.
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => snapStartTo(liveVenueConflict.bufferEndTime)}
                    className="btn btn-sm bg-teal-400/20 text-teal-200 border border-teal-300/40 hover:bg-teal-400/30 text-[11px]"
                  >
                    Use {fmtTime(liveVenueConflict.bufferEndTime)}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Concise turnaround note */}
          <p className="flex items-center gap-2 text-xs text-slate-400">
            <Clock className="h-3.5 w-3.5 shrink-0 text-teal-300" />
            <span>
              Includes a {form.bufferMinutes}-min setup/cleanup gap — reserved until{" "}
              <span className="font-semibold text-slate-200">
                {bufferEndDate ? fmtDateTime(bufferEndDate) : "—"}
              </span>
              .
            </span>
          </p>
        </div>

        {/* Submit Bar */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="btn btn-ghost"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || loading}
            className="btn btn-primary px-6"
          >
            {submitting ? (
              <Spinner />
            ) : (
              <>
                <CalendarPlus className="h-4 w-4" /> Submit Booking Request
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
