import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  BadgeCheck,
  Building2,
  Calendar,
  Clock,
  ShieldAlert,
  User,
  Award,
  Copy,
  Check,
  ArrowLeft,
} from "lucide-react";
import api, { errMsg } from "../api/client";
import Logo from "../components/Logo";
import { Spinner } from "../components/ui";
import { fmtDateTime, fmtRange } from "../utils/format";

export default function VerifyCertificate() {
  const { registrationId } = useParams();
  const [searchParams] = useSearchParams();
  const codeParam = searchParams.get("code") || "";

  const [loading, setLoading] = useState(true);
  const [certificate, setCertificate] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    async function verify() {
      try {
        setLoading(true);
        setError(null);
        const res = await api.get(`/certificates/verify/${registrationId}`, {
          params: codeParam ? { code: codeParam } : undefined,
        });
        if (active) setCertificate(res.data.certificate);
      } catch (err) {
        if (active) setError(errMsg(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    verify();
    return () => {
      active = false;
    };
  }, [registrationId, codeParam]);

  function handleCopyLink() {
    const url = certificate
      ? `${window.location.origin}/verify/${certificate.registrationId}?code=${certificate.verificationCode}`
      : window.location.href;
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-12">
      <div className="pointer-events-none absolute -left-40 -top-40 h-[460px] w-[460px] rounded-full bg-teal-400/15 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 right-0 h-[420px] w-[420px] rounded-full bg-violet-500/15 blur-[120px]" />

      <div className="relative z-10 w-full max-w-xl">
        {/* Brand Header */}
        <div className="mb-8 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <Logo size={38} />
            <div>
              <p className="font-display text-lg font-bold leading-none text-white">Orchestr</p>
              <p className="mt-1 text-[10px] uppercase tracking-[0.16em] text-slate-500">
                Certificate Verification
              </p>
            </div>
          </Link>

          <Link to="/login" className="btn btn-ghost btn-sm">
            <ArrowLeft className="h-3.5 w-3.5" /> Portal
          </Link>
        </div>

        {/* Verification Card */}
        <div className="glass p-7 sm:p-8">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <Spinner className="h-6 w-6 text-teal-300" />
              <p className="text-xs text-slate-400">Verifying cryptographic signature...</p>
            </div>
          ) : error || !certificate ? (
            <div className="flex flex-col items-center text-center py-6">
              <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400 ring-1 ring-rose-400/30">
                <ShieldAlert className="h-7 w-7" />
              </span>
              <h1 className="text-xl font-bold text-white">Certificate Not Verified</h1>
              <p className="mt-2 max-w-md text-sm text-rose-200/90">
                {error || "This certificate could not be verified against campus attendance records."}
              </p>
              <p className="mt-4 text-xs text-slate-500 font-mono break-all">
                Ref: {registrationId}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Verified Banner */}
              <div className="flex items-start gap-3.5 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/20 text-emerald-300">
                  <BadgeCheck className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Authentic Attendance Record
                  </p>
                  <p className="mt-0.5 text-xs text-slate-300">
                    Verified against official Orchestr door QR check-in logs and HMAC-SHA256 signature.
                  </p>
                </div>
              </div>

              {/* Attendee & Event */}
              <div className="text-center py-2">
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Awarded To</p>
                <h1 className="mt-1 font-display text-3xl font-bold text-white">
                  {certificate.studentName}
                </h1>
                <p className="mt-1 text-xs font-medium text-teal-300">
                  {certificate.department} Department
                </p>

                <div className="mt-5 rounded-2xl border border-white/[0.06] bg-ink-950/60 p-4 text-left space-y-2.5 text-xs">
                  <div className="flex items-start gap-2.5">
                    <Award className="h-4 w-4 shrink-0 text-teal-300 mt-0.5" />
                    <div>
                      <p className="text-[10.5px] uppercase tracking-wider text-slate-500">Event</p>
                      <p className="font-bold text-white text-sm">{certificate.eventTitle}</p>
                      <p className="text-slate-400">Hosted by {certificate.clubName}</p>
                    </div>
                  </div>

                  <div className="grid gap-2.5 pt-2 border-t border-white/[0.06] sm:grid-cols-2">
                    <div className="flex items-start gap-2">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-500 mt-0.5" />
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-slate-500">Venue</p>
                        <p className="font-medium text-slate-200">
                          {certificate.venueName}
                          {certificate.venueBuilding ? ` (${certificate.venueBuilding})` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-500 mt-0.5" />
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-slate-500">Event Schedule</p>
                        <p className="font-medium text-slate-200">
                          {fmtRange(certificate.eventStartTime, certificate.eventEndTime)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 sm:col-span-2">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-400 mt-0.5" />
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-slate-500">
                          Verified Door Check-In
                        </p>
                        <p className="font-medium text-emerald-300">
                          {fmtDateTime(certificate.checkedInAt)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Cryptographic Verification Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-ink-900/80 px-4 py-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    HMAC-SHA256 Verification ID
                  </p>
                  <p className="font-mono text-sm font-bold text-teal-300">
                    {certificate.verificationCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="btn btn-ghost btn-sm border border-white/10"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-300" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Copy Verify Link
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
