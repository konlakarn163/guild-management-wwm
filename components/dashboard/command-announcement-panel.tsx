"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, Copy, Pencil, Play, Plus, RotateCcw, Save, Settings2, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/client-auth";
import { getRealtimeSocket } from "@/lib/realtime";
import type {
  CommandAnnouncementMessages,
  CommandAnnouncementRealtimeUpdate,
  CommandAnnouncementState,
} from "@/lib/types";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";

const API_PATH = "/api/command-announcements";
const ANNOUNCEMENT_DURATION_SECONDS = 1800;
const DANGEROUS_TEXT_PATTERN = /(luzeldon|ลูเซลดอน)/i;
const DANGEROUS_TEXT_SPLIT = /(luzeldon|ลูเซลดอน)/gi;
const START_OPTIONS = [
  { label: "เริ่มเลย", seconds: 0 },
  { label: "30 วินาที", seconds: 30 },
  { label: "1 นาที", seconds: 60 },
  { label: "2 นาที", seconds: 120 },
  { label: "3 นาที", seconds: 180 },
  { label: "4 นาที", seconds: 240 },
];

interface DraftCommandMessage {
  id: string;
  seconds: string;
  msg: string;
}

function buildCommandAnnouncementMessages(drafts: DraftCommandMessage[]): CommandAnnouncementMessages {
  const messages: CommandAnnouncementMessages = {};

  for (const draft of drafts) {
    const seconds = Number(draft.seconds);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > ANNOUNCEMENT_DURATION_SECONDS) {
      throw new Error("เวลาแจ้งเตือนต้องอยู่ระหว่าง 1 ถึง 1,800 วินาที");
    }

    const key = String(seconds);
    if (key in messages) {
      throw new Error(`มีรายการเวลา ${seconds} วินาทีซ้ำกัน`);
    }

    const msg = draft.msg.trim();
    if (!msg) {
      throw new Error(`กรุณาใส่ข้อความสำหรับเวลา ${seconds} วินาที`);
    }

    messages[key] = { msg };
  }

  return messages;
}

function formatTime(seconds: number): string {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60).toString().padStart(2, "0");
  const remainder = (safeSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function formatDurationLabel(value: string): string {
  const seconds = Number(value);
  if (!Number.isInteger(seconds) || seconds < 1) return "กรอกเวลาเป็นวินาที";

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  const parts = [
    ...(minutes > 0 ? [`${minutes} นาที`] : []),
    ...(remainingSeconds > 0 ? [`${remainingSeconds} วินาที`] : []),
  ];
  return `เหลือ ${parts.join(" ")}`;
}

function parseMinutesSeconds(value: string): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return Number.NaN;

  const minutes = Number(match[1]);
  const seconds = Number(match[2] ?? 0);
  if (seconds > 59) return Number.NaN;

  return minutes * 60 + seconds;
}

function getDisplayTime(state: CommandAnnouncementState, now: number): { label: string; time: string } {
  if (state.phase === "waiting" && state.scheduled_start_at) {
    const untilStart = Math.ceil((Date.parse(state.scheduled_start_at) - now) / 1000);
    if (untilStart > 0) return { label: "เริ่มรอบใน", time: formatTime(untilStart) };
    return { label: "เวลาที่เหลือ", time: formatTime(ANNOUNCEMENT_DURATION_SECONDS - Math.floor((now - Date.parse(state.scheduled_start_at)) / 1000)) };
  }

  if (state.phase === "running" && state.started_at) {
    const elapsed = Math.floor((now - Date.parse(state.started_at)) / 1000);
    return { label: "เวลาที่เหลือ", time: formatTime(ANNOUNCEMENT_DURATION_SECONDS - elapsed) };
  }

  if (state.phase === "completed") return { label: "สิ้นสุดรอบ", time: "00:00" };
  return { label: "พร้อมเริ่ม", time: "30:00" };
}

function DangerAwareTextarea({
  value,
  onChange,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  const mirrorRef = useRef<HTMLDivElement>(null);
  const isDangerous = DANGEROUS_TEXT_PATTERN.test(value);
  const parts = value.split(DANGEROUS_TEXT_SPLIT);

  return (
    <div className="relative mt-1 sm:mt-0">
      <textarea
        aria-label={ariaLabel}
        rows={2}
        maxLength={2000}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onScroll={(event) => {
          if (mirrorRef.current) mirrorRef.current.style.transform = `translateY(-${event.currentTarget.scrollTop}px)`;
        }}
        className="block min-h-10 w-full resize-none rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm leading-6 text-slate-100 outline-none transition [field-sizing:content] placeholder:text-slate-600 focus:border-white/35 focus:ring-2 focus:ring-white/10"
      />
      {isDangerous ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div
            ref={mirrorRef}
            className="whitespace-pre-wrap break-words border border-transparent px-3 py-2 text-sm leading-6 text-transparent"
          >
            {parts.map((part, index) => {
              if (index % 2 === 0) return <span key={index}>{part}</span>;
              return (
                <mark key={index} className="relative rounded-sm bg-rose-500/25 text-transparent underline decoration-rose-400 decoration-wavy underline-offset-4">
                  {part}
                  <span className="absolute bottom-full left-1/2 z-10 mb-2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-rose-400/40 bg-[#1a0d10] px-2.5 py-1 text-[11px] font-semibold leading-none text-rose-200 no-underline shadow-[0_6px_16px_rgba(0,0,0,0.5)] motion-safe:animate-[cat-wiggle_2.4s_ease-in-out_infinite]">
                    <AlertTriangle size={12} aria-hidden="true" />
                    ข้อความอันตราย
                    <span className="absolute left-1/2 top-full -mt-[5px] h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-b border-r border-rose-400/40 bg-[#1a0d10]" />
                  </span>
                </mark>
              );
            })}
            {" "}
          </div>
        </div>
      ) : null}
      {isDangerous ? <span role="status" className="sr-only">ข้อความอันตราย</span> : null}
    </div>
  );
}

export function CommandAnnouncementPanel() {
  const [state, setState] = useState<CommandAnnouncementState | null>(null);
  const [selectedDelay, setSelectedDelay] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [draftMessages, setDraftMessages] = useState<DraftCommandMessage[]>([]);
  const [editingTime, setEditingTime] = useState<{ id: string; seconds: string } | null>(null);
  const [newTimeSeconds, setNewTimeSeconds] = useState("");
  const [minutesToConvert, setMinutesToConvert] = useState("1");
  const [conversionMessage, setConversionMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingConfig, setIsLoadingConfig] = useState(false);
  const [isActing, setIsActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const countdownPhase = state?.phase;
  const countdownStartedAt = state?.started_at;

  useEffect(() => {
    let isMounted = true;
    let hasConnected = false;
    let latestRealtimeUpdate: CommandAnnouncementRealtimeUpdate | null = null;
    const socket = getRealtimeSocket();
    const loadState = async () => {
      try {
        const token = await getAccessToken();
        if (!token) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
        const nextState = await apiFetch<CommandAnnouncementState>(API_PATH, { token });
        if (isMounted) {
          const latestUpdate = latestRealtimeUpdate;
          setState(latestUpdate && latestUpdate.updated_at > nextState.updated_at
            ? { ...nextState, ...latestUpdate }
            : nextState);
        }
      } catch (loadError) {
        if (isMounted) setError(loadError instanceof Error ? loadError.message : "โหลดข้อมูลไม่สำเร็จ");
      }
    };
    const onStateUpdate = (update: CommandAnnouncementRealtimeUpdate) => {
      latestRealtimeUpdate = update;
      if (isMounted) {
        setState((current) => current ? { ...current, ...update } : current);
      }
    };
    const onConnect = () => {
      if (hasConnected) void loadState();
      hasConnected = true;
    };

    socket.on("commandAnnouncements:stateUpdated", onStateUpdate);
    socket.on("connect", onConnect);
    void loadState();
    const clockInterval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      isMounted = false;
      socket.off("commandAnnouncements:stateUpdated", onStateUpdate);
      socket.off("connect", onConnect);
      window.clearInterval(clockInterval);
    };
  }, []);

  useEffect(() => {
    if (countdownPhase !== "running" || !countdownStartedAt) return;

    let isMounted = true;
    let timeoutId: number;
    const scheduleRefresh = (delayMs: number) => {
      timeoutId = window.setTimeout(() => void refreshState(), delayMs);
    };
    const refreshState = async () => {
      try {
        const token = await getAccessToken();
        if (!token) {
          if (isMounted) scheduleRefresh(2000);
          return;
        }

        const latestState = await apiFetch<CommandAnnouncementState>(API_PATH, { token });
        if (!isMounted) return;
        if (latestState.phase === "running") {
          scheduleRefresh(2000);
        } else {
          setState(latestState);
        }
      } catch {
        if (isMounted) scheduleRefresh(5000);
      }
    };

    const expiresAt = Date.parse(countdownStartedAt) + ANNOUNCEMENT_DURATION_SECONDS * 1000;
    scheduleRefresh(Math.max(0, expiresAt - Date.now() + 1000));

    return () => {
      isMounted = false;
      window.clearTimeout(timeoutId);
    };
  }, [countdownPhase, countdownStartedAt]);

  useEffect(() => {
    if (!isConfigOpen && !isResetConfirmOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsConfigOpen(false);
        setIsResetConfirmOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isConfigOpen, isResetConfirmOpen]);

  const startCountdown = async () => {
    setIsActing(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
      const nextState = await apiFetch<CommandAnnouncementState>(`${API_PATH}/start`, {
        method: "POST",
        token,
        body: JSON.stringify({ delaySeconds: selectedDelay }),
      });
      setState(nextState);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "เริ่มประกาศไม่สำเร็จ");
    } finally {
      setIsActing(false);
    }
  };

  const resetCountdown = async () => {
    setIsActing(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
      const nextState = await apiFetch<CommandAnnouncementState>(`${API_PATH}/reset`, {
        method: "POST",
        token,
      });
      setState(nextState);
      setIsResetConfirmOpen(false);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "รีเซ็ตไม่สำเร็จ");
    } finally {
      setIsActing(false);
    }
  };

  const saveMessages = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const messages = buildCommandAnnouncementMessages(draftMessages);
      const token = await getAccessToken();
      if (!token) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
      const nextState = await apiFetch<CommandAnnouncementState>(`${API_PATH}/messages`, {
        method: "PUT",
        token,
        body: JSON.stringify(messages),
      });
      setState(nextState);
      setIsConfigOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "บันทึกข้อความไม่สำเร็จ");
    } finally {
      setIsSaving(false);
    }
  };

  const openConfig = async () => {
    setIsLoadingConfig(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
      const latestState = await apiFetch<CommandAnnouncementState>(API_PATH, { token });
      setState(latestState);
      setDraftMessages(
        Object.entries(latestState.messages)
          .map(([seconds, message]) => ({ id: crypto.randomUUID(), seconds, msg: message.msg }))
          .sort((left, right) => Number(right.seconds) - Number(left.seconds)),
      );
      setEditingTime(null);
      setNewTimeSeconds("");
      setMinutesToConvert("1");
      setConversionMessage(null);
      setIsConfigOpen(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "โหลดข้อความไม่สำเร็จ");
    } finally {
      setIsLoadingConfig(false);
    }
  };

  const addMessage = (seconds: number) => {
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > ANNOUNCEMENT_DURATION_SECONDS) {
      setError("เวลาแจ้งเตือนต้องอยู่ระหว่าง 1 ถึง 1,800 วินาที");
      return;
    }
    if (draftMessages.some((draft) => Number(draft.seconds) === seconds)) {
      setError(`มีรายการเวลา ${seconds} วินาทีอยู่แล้ว`);
      return;
    }

    const id = crypto.randomUUID();
    setDraftMessages((current) => [
      ...current,
      { id, seconds: String(seconds), msg: "" },
    ].sort((left, right) => Number(right.seconds) - Number(left.seconds)));
    setEditingTime({ id, seconds: String(seconds) });
    setError(null);
  };

  const saveEditedTime = () => {
    if (!editingTime) return;
    const seconds = Number(editingTime.seconds);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > ANNOUNCEMENT_DURATION_SECONDS) {
      setError("เวลาแจ้งเตือนต้องอยู่ระหว่าง 1 ถึง 1,800 วินาที");
      return;
    }
    if (draftMessages.some((draft) => draft.id !== editingTime.id && Number(draft.seconds) === seconds)) {
      setError(`มีรายการเวลา ${seconds} วินาทีอยู่แล้ว`);
      return;
    }

    setDraftMessages((current) => current
      .map((draft) => draft.id === editingTime.id ? { ...draft, seconds: String(seconds) } : draft)
      .sort((left, right) => Number(right.seconds) - Number(left.seconds)));
    setEditingTime(null);
    setError(null);
  };

  const addNewTime = () => {
    const seconds = Number(newTimeSeconds);
    addMessage(seconds);
    if (Number.isInteger(seconds) && seconds >= 1 && seconds <= ANNOUNCEMENT_DURATION_SECONDS) {
      setNewTimeSeconds("");
    }
  };

  const convertedSeconds = parseMinutesSeconds(minutesToConvert);
  const canUseConvertedSeconds = Number.isFinite(convertedSeconds)
    && convertedSeconds >= 1
    && convertedSeconds <= ANNOUNCEMENT_DURATION_SECONDS;

  const copyConvertedSeconds = async () => {
    if (!canUseConvertedSeconds) return;
    try {
      await navigator.clipboard.writeText(String(convertedSeconds));
      setConversionMessage(`คัดลอก ${convertedSeconds} วินาทีแล้ว`);
    } catch {
      setConversionMessage("คัดลอกไม่สำเร็จ");
    }
  };

  const timer = state ? getDisplayTime(state, now) : { label: "กำลังโหลด", time: "--:--" };
  const statusLabel = state?.phase === "waiting"
    ? "รอเริ่ม"
    : state?.phase === "running"
      ? "กำลังทำงาน"
      : state?.phase === "completed"
        ? "จบรอบแล้ว"
        : "หยุดอยู่";
  const isCountdownActive = state?.phase === "waiting" || state?.phase === "running";

  return (
    <SectionCard
      cat
      title="Command announce"
      subtitle="ตั้งเวลาและข้อความที่บอทจะประกาศใน Discord ระหว่าง Guild War"
      action={
        <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 sm:block sm:w-auto sm:min-w-32 sm:border-0 sm:bg-transparent sm:p-0 sm:text-right">
          <p className="text-xs text-slate-400">{timer.label}</p>
          <p className="text-3xl font-semibold leading-tight tabular-nums text-white">{timer.time}</p>
          <p className="text-xs text-slate-400">{statusLabel}</p>
        </div>
      }
    >
      <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap" aria-label="เวลาเริ่มรอบ">
        {START_OPTIONS.map((option) => (
          <button
            key={option.seconds}
            type="button"
            aria-pressed={selectedDelay === option.seconds}
            onClick={() => setSelectedDelay(option.seconds)}
            disabled={isCountdownActive || isActing}
            className={`min-h-9 rounded-full border px-4 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:opacity-50 ${selectedDelay === option.seconds
              ? "chrome border-transparent"
              : "border-white/10 bg-white/[0.04] text-slate-200 hover:border-white/25 hover:bg-white/[0.08]"
              }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-white/[0.07] pt-4 sm:flex sm:flex-wrap">
        <Button type="button" className="col-span-2" onClick={() => void startCountdown()} disabled={!state || isCountdownActive || isActing}>
          <Play size={15} aria-hidden="true" />
          Start
        </Button>
        <Button type="button" variant="outline" onClick={() => setIsResetConfirmOpen(true)} disabled={!state || isActing}>
          <RotateCcw size={15} aria-hidden="true" />
          Reset
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void openConfig()}
          disabled={!state || isLoadingConfig}
        >
          <Settings2 size={15} aria-hidden="true" />
          Config msg
        </Button>
      </div>

      {isCountdownActive ? (
        <p className="mt-3 text-sm text-slate-400">มีรอบประกาศทำงานอยู่ กด Reset ก่อนเริ่มรอบใหม่</p>
      ) : null}

      {error ? <p className="mt-3 text-sm text-rose-300" role="alert">{error}</p> : null}

      {isResetConfirmOpen ? createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isActing) setIsResetConfirmOpen(false);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="command-reset-title"
            aria-describedby="command-reset-description"
            className="glass-panel w-full max-w-md rounded-[1.25rem] border border-white/10 p-6"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 shrink-0 text-rose-300" size={20} aria-hidden="true" />
              <div>
                <h3 id="command-reset-title" className="text-lg font-semibold text-white">ยืนยันยกเลิกรอบ?</h3>
                <p id="command-reset-description" className="mt-2 text-sm leading-6 text-slate-300">
                  การนับถอยหลังและประกาศที่รออยู่จะถูกยกเลิก
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsResetConfirmOpen(false)}
                disabled={isActing}
              >
                กลับ
              </Button>
              <Button
                type="button"
                variant="outline"
                className="border-rose-400/30 text-rose-200 hover:bg-rose-500/10"
                onClick={() => void resetCountdown()}
                disabled={isActing}
              >
                <RotateCcw size={15} aria-hidden="true" />
                {isActing ? "กำลังยกเลิก" : "ยืนยันยกเลิก"}
              </Button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {isConfigOpen ? createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsConfigOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="command-config-title"
            className="glass-panel flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-[1.25rem] border border-white/10"
          >
            <header className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3">
                <h3 id="command-config-title" className="text-2xl leading-none tracking-wide text-white">Config msg</h3>
                <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-xs font-semibold tabular-nums text-slate-300">{draftMessages.length} รายการ</span>
              </div>
              <button
                type="button"
                aria-label="ปิดหน้าต่าง"
                onClick={() => setIsConfigOpen(false)}
                className="rounded-full p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div className="overflow-y-auto px-5 py-5 sm:px-6">
              <div className="grid gap-5 rounded-xl border border-white/[0.07] bg-white/[0.03] p-4 md:grid-cols-2">
                <div>
                  <label htmlFor="minutes-to-seconds" className="mb-2 block text-xs font-medium text-slate-400">
                    แปลงนาที.วินาทีเป็นวินาที
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id="minutes-to-seconds"
                      type="text"
                      inputMode="decimal"
                      value={minutesToConvert}
                      onChange={(event) => {
                        setMinutesToConvert(event.target.value);
                        setConversionMessage(null);
                      }}
                      placeholder="เช่น 5.30"
                      className="h-10 w-24 rounded-lg border border-white/10 bg-black/40 text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-white/35 focus:ring-2 focus:ring-white/10 px-3"
                    />
                    <output className="min-w-20 text-sm font-semibold tabular-nums text-slate-200" aria-live="polite">
                      {canUseConvertedSeconds ? `${convertedSeconds} วินาที` : "-- วินาที"}
                    </output>
                    <button
                      type="button"
                      title="คัดลอกวินาที"
                      aria-label="คัดลอกวินาที"
                      onClick={() => void copyConvertedSeconds()}
                      disabled={!canUseConvertedSeconds}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition border border-white/10 hover:bg-white/10 hover:text-white disabled:opacity-40"
                    >
                      <Copy size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => canUseConvertedSeconds && addMessage(convertedSeconds)}
                      disabled={!canUseConvertedSeconds}
                      className="chrome inline-flex h-9 items-center gap-1 rounded-full px-4 text-sm font-semibold disabled:opacity-40"
                    >
                      <Plus size={15} aria-hidden="true" />
                      เพิ่มเวลา
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">รูปแบบ นาที.วินาที เช่น 5.30 = 5 นาที 30 วินาที</p>
                  {conversionMessage ? <p className="mt-1 text-xs text-slate-400" aria-live="polite">{conversionMessage}</p> : null}
                </div>
                <div>
                  <label htmlFor="new-message-seconds" className="mb-2 block text-xs font-medium text-slate-400">
                    เพิ่มเวลาเป็นวินาที
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="new-message-seconds"
                      type="number"
                      min="1"
                      max={ANNOUNCEMENT_DURATION_SECONDS}
                      step="1"
                      value={newTimeSeconds}
                      onChange={(event) => setNewTimeSeconds(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") addNewTime();
                      }}
                      placeholder="เช่น 60"
                      className="h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-white/35 focus:ring-2 focus:ring-white/10 px-3"
                    />
                    <Button type="button" variant="outline" onClick={addNewTime}>
                      <Plus size={15} aria-hidden="true" />
                      เพิ่มรายการ
                    </Button>
                  </div>
                </div>
              </div>

              <div className="mt-5">
                {draftMessages.length > 0 ? (
                  <div className="hidden grid-cols-[13rem_minmax(0,1fr)_2.25rem] gap-3 px-1 pb-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500 sm:grid">
                    <span>เวลาเหลือ</span>
                    <span>ข้อความประกาศ</span>
                    <span className="sr-only">ลบ</span>
                  </div>
                ) : null}
                {draftMessages.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/10 py-8 text-center text-sm text-slate-500">ยังไม่มีเวลาแจ้งเตือน</p>
                ) : draftMessages.map((draft) => (
                  <div
                    key={draft.id}
                    className="grid grid-cols-[minmax(0,1fr)_2.25rem] items-start gap-x-3 gap-y-2 border-t border-white/[0.06] px-1 py-3 sm:grid-cols-[13rem_minmax(0,1fr)_2.25rem]"
                  >
                    <div className="min-w-0">
                      <div className="flex w-full flex-col">
                        <span className="text-xs text-slate-400 sm:sr-only">เวลาเหลือ</span>
                        {editingTime?.id === draft.id ? (
                          <>
                            <div className="mt-1 flex items-center gap-1 sm:mt-0">
                              <input
                                type="number"
                                min="1"
                                max={ANNOUNCEMENT_DURATION_SECONDS}
                                step="1"
                                aria-label="เวลาเหลือเป็นวินาที"
                                value={editingTime.seconds}
                                onChange={(event) => setEditingTime({ id: draft.id, seconds: event.target.value })}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") saveEditedTime();
                                  if (event.key === "Escape") setEditingTime(null);
                                }}
                                className="h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-white/35 focus:ring-2 focus:ring-white/10 px-3 tabular-nums"
                              />
                              <button
                                type="button"
                                title="บันทึกเวลา"
                                aria-label="บันทึกเวลา"
                                onClick={saveEditedTime}
                                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-emerald-300 transition hover:bg-emerald-500/10"
                              >
                                <Check size={15} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                title="ยกเลิกแก้ไขเวลา"
                                aria-label="ยกเลิกแก้ไขเวลา"
                                onClick={() => setEditingTime(null)}
                                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white"
                              >
                                <X size={15} aria-hidden="true" />
                              </button>
                            </div>
                            <span className="mt-1 block text-xs text-slate-400" aria-live="polite">
                              {formatDurationLabel(editingTime.seconds)}
                            </span>
                          </>
                        ) : (
                          <div className="mt-1 flex min-h-10 items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] pl-3 pr-1 sm:mt-0">
                            <span className="text-sm font-medium tabular-nums text-slate-100">{formatDurationLabel(draft.seconds)}</span>
                            <button
                              type="button"
                              title="แก้ไขเวลา"
                              aria-label={`แก้ไขเวลา ${draft.seconds} วินาที`}
                              onClick={() => setEditingTime({ id: draft.id, seconds: draft.seconds })}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-white/10 hover:text-white"
                            >
                              <Pencil size={14} aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <label className="col-span-2 row-start-2 flex min-w-0 flex-col text-xs text-slate-400 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                      <span className="text-xs text-slate-400 sm:sr-only">ข้อความประกาศ</span>
                      <DangerAwareTextarea
                        ariaLabel={`ข้อความเมื่อเหลือ ${draft.seconds} วินาที`}
                        value={draft.msg}
                        onChange={(msg) => setDraftMessages((current) => current.map((item) => (
                          item.id === draft.id ? { ...item, msg } : item
                        )))}
                      />
                    </label>
                    <div className="col-start-2 row-start-1 flex justify-end pt-5 sm:col-start-3 sm:pt-0.5">
                      <button
                        type="button"
                        title="ลบเวลาแจ้งเตือน"
                        aria-label={`ลบเวลา ${draft.seconds} วินาที`}
                        onClick={() => {
                          setDraftMessages((current) => current.filter((item) => item.id !== draft.id));
                          if (editingTime?.id === draft.id) setEditingTime(null);
                        }}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <footer className="flex justify-end gap-2 border-t border-white/[0.07] px-5 py-4 sm:px-6">
              <Button type="button" variant="outline" onClick={() => setIsConfigOpen(false)} disabled={isSaving}>
                ยกเลิก
              </Button>
              <Button type="button" onClick={() => void saveMessages()} disabled={isSaving}>
                <Save size={15} aria-hidden="true" />
                {isSaving ? "กำลังบันทึก" : "บันทึก"}
              </Button>
            </footer>
          </div>
        </div>,
        document.body,
      ) : null}
    </SectionCard>
  );
}