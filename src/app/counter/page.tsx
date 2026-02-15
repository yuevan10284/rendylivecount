"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import confetti from "canvas-confetti";

// --- Milestones ---
const SUB_MILESTONES = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000];
const MRR_MILESTONES = [
  500_00, 1000_00, 2500_00, 5000_00, 10000_00, 25000_00, 50000_00, 100000_00,
]; // in cents

function getNextMilestone(current: number, milestones: number[]) {
  for (const m of milestones) {
    if (current < m) return m;
  }
  return milestones[milestones.length - 1]! * 2;
}

function getPrevMilestone(current: number, milestones: number[]) {
  let prev = 0;
  for (const m of milestones) {
    if (current < m) return prev;
    prev = m;
  }
  return prev;
}

// --- Animated number hook ---
function useAnimatedNumber(target: number, duration = 650) {
  const [display, setDisplay] = useState(target);
  const animRef = useRef<number | null>(null);
  const startRef = useRef(target);
  const startTimeRef = useRef(0);

  useEffect(() => {
    if (animRef.current) cancelAnimationFrame(animRef.current);

    const from = startRef.current;
    const diff = target - from;
    if (diff === 0) return;

    startTimeRef.current = performance.now();

    function tick(now: number) {
      const elapsed = now - startTimeRef.current;
      const progress = Math.min(elapsed / duration, 1);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(from + diff * eased);
      setDisplay(current);

      if (progress < 1) {
        animRef.current = requestAnimationFrame(tick);
      } else {
        startRef.current = target;
        animRef.current = null;
      }
    }

    animRef.current = requestAnimationFrame(tick);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [target, duration]);

  // Update startRef when display settles
  useEffect(() => {
    startRef.current = display;
  }, [display]);

  return display;
}

// --- Format helpers ---
function formatMRR(cents: number) {
  const dollars = cents / 100;
  if (dollars >= 1000) {
    return `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  }
  return `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatMilestoneMRR(cents: number) {
  const dollars = cents / 100;
  if (dollars >= 1000) return `$${(dollars / 1000).toFixed(0)}k`;
  return `$${dollars.toFixed(0)}`;
}

// --- Connection status ---
type ConnectionStatus = "connecting" | "live" | "reconnecting";

// --- Confetti ---
function fireConfetti() {
  const duration = 3000;
  const end = Date.now() + duration;

  (function frame() {
    confetti({
      particleCount: 3,
      angle: 60,
      spread: 55,
      origin: { x: 0 },
    });
    confetti({
      particleCount: 3,
      angle: 120,
      spread: 55,
      origin: { x: 1 },
    });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
}

// --- Main Component ---
export default function CounterPage() {
  const [mrrCents, setMrrCents] = useState(0);
  const [activeSubs, setActiveSubs] = useState(0);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [lastMilestoneSubs, setLastMilestoneSubs] = useState(0);
  const [lastMilestoneMrr, setLastMilestoneMrr] = useState(0);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const prevSubsRef = useRef(0);
  const prevMrrRef = useRef(0);
  const initializedRef = useRef(false);

  const animatedMRR = useAnimatedNumber(mrrCents);
  const animatedSubs = useAnimatedNumber(activeSubs);

  // Check milestones and fire confetti
  const checkMilestones = useCallback(
    (newSubs: number, newMrr: number) => {
      if (!initializedRef.current) return;

      let crossed = false;

      // Check subscriber milestones
      for (const m of SUB_MILESTONES) {
        if (prevSubsRef.current < m && newSubs >= m) {
          crossed = true;
          setLastMilestoneSubs(m);
        }
      }

      // Check MRR milestones
      for (const m of MRR_MILESTONES) {
        if (prevMrrRef.current < m && newMrr >= m) {
          crossed = true;
          setLastMilestoneMrr(m);
        }
      }

      if (crossed) fireConfetti();
    },
    [],
  );

  const connect = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    const es = new EventSource("/api/metrics/stream");
    eventSourceRef.current = es;

    es.addEventListener("hello", (e) => {
      const data = JSON.parse(e.data);
      setMrrCents(data.mrrCents);
      setActiveSubs(data.activeSubs);
      setLastMilestoneSubs(data.lastMilestoneSubs ?? 0);
      setLastMilestoneMrr(data.lastMilestoneMrr ?? 0);
      prevSubsRef.current = data.activeSubs;
      prevMrrRef.current = data.mrrCents;
      initializedRef.current = true;
      setStatus("live");
    });

    es.addEventListener("metrics", (e) => {
      const data = JSON.parse(e.data);
      checkMilestones(data.activeSubs, data.mrrCents);
      prevSubsRef.current = data.activeSubs;
      prevMrrRef.current = data.mrrCents;
      setMrrCents(data.mrrCents);
      setActiveSubs(data.activeSubs);
      setStatus("live");
    });

    es.onerror = () => {
      setStatus("reconnecting");
      es.close();
      // Reconnect with exponential backoff capped at 10s
      reconnectTimeoutRef.current = setTimeout(() => {
        connect();
      }, 3000);
    };
  }, [checkMilestones]);

  useEffect(() => {
    connect();

    return () => {
      eventSourceRef.current?.close();
      if (reconnectTimeoutRef.current)
        clearTimeout(reconnectTimeoutRef.current);
    };
  }, [connect]);

  // Milestone progress
  const nextSubMilestone = getNextMilestone(activeSubs, SUB_MILESTONES);
  const prevSubMilestone = getPrevMilestone(activeSubs, SUB_MILESTONES);
  const subProgress =
    nextSubMilestone === prevSubMilestone
      ? 100
      : ((activeSubs - prevSubMilestone) /
          (nextSubMilestone - prevSubMilestone)) *
        100;

  const nextMrrMilestone = getNextMilestone(mrrCents, MRR_MILESTONES);
  const prevMrrMilestone = getPrevMilestone(mrrCents, MRR_MILESTONES);
  const mrrProgress =
    nextMrrMilestone === prevMrrMilestone
      ? 100
      : ((mrrCents - prevMrrMilestone) /
          (nextMrrMilestone - prevMrrMilestone)) *
        100;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-10 p-8">
      {/* Status indicator */}
      <div className="fixed top-6 right-6 flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm backdrop-blur">
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full ${
            status === "live"
              ? "animate-pulse bg-green-400"
              : status === "reconnecting"
                ? "animate-pulse bg-yellow-400"
                : "animate-pulse bg-blue-400"
          }`}
        />
        <span className="capitalize text-gray-400">{status}</span>
      </div>

      {/* Logo */}
      <svg height="33" viewBox="0 0 443 120" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-28 md:w-36">
        <g clipPath="url(#clip0_6725_5877)">
          <path d="M205.501 91.0984C183.348 91.0984 167.953 75.4332 167.953 53.9613C167.953 32.4894 183.488 16.8242 205.23 16.8242C225.759 16.8242 239.529 32.3587 239.529 53.9613C239.529 55.8564 239.399 58.153 238.988 59.9081H187.53C189.556 69.0943 195.904 74.3596 205.632 74.3596C213.464 74.3596 218.599 71.9324 223.192 66.1163L234.133 77.5991C226.973 86.916 217.385 91.1077 205.501 91.1077V91.0984ZM187.539 47.8838H221.035C219.682 39.1083 213.604 33.3016 204.829 33.3016C196.053 33.3016 189.434 38.8376 187.539 47.8838Z" fill="white"/>
          <path d="M80.6037 0H24.2726C10.8672 0 0 10.8672 0 24.2726V80.6037C0 94.0091 10.8672 104.876 24.2726 104.876H80.6037C94.0091 104.876 104.876 94.0091 104.876 80.6037V24.2726C104.876 10.8672 94.0091 0 80.6037 0Z" fill="white"/>
          <path d="M150.649 18.9883C148.371 18.9883 146.196 19.8938 144.59 21.4996L130.363 35.727C128.757 37.3328 127.852 39.5173 127.852 41.7859V88.94H146.756V41.8885C146.756 40.5255 145.991 39.2839 144.768 38.6771L138.578 35.587H169.358V18.9883H150.658H150.649Z" fill="white"/>
          <path d="M285.093 18.9766H267.243C264.965 18.9766 262.79 19.8821 261.184 21.4878L246.957 35.7153C245.351 37.321 244.445 39.5056 244.445 41.7741V88.9283H263.35V41.8862C263.35 40.5232 262.584 39.2815 261.361 38.6747L255.172 35.5846H285.093V88.9283H303.997V18.9766H285.093Z" fill="white"/>
          <path d="M354.46 0V18.9793H336.61C334.332 18.9793 332.157 19.8849 330.551 21.4906L316.324 35.7181C314.718 37.3238 313.812 39.5083 313.812 41.7769V88.9311H351.696C353.974 88.9311 356.15 88.0255 357.755 86.4198L370.853 73.3219C372.459 71.7162 373.364 69.5317 373.364 67.2631V0H354.46ZM332.717 72.4631V41.8889C332.717 40.5259 331.952 39.2843 330.729 38.6775L324.539 35.5874H354.46V72.4537H332.717V72.4631Z" fill="white"/>
          <path d="M56.7552 18.5312C54.552 18.5312 52.4328 19.4088 50.8737 20.9678L37.085 34.7565C35.526 36.3156 34.6484 38.4254 34.6484 40.6287V86.3358H52.9743V40.7313C52.9743 39.415 52.2274 38.2107 51.0511 37.6226L45.0483 34.6259H74.8849V18.5312H56.7552Z" fill="#0a0a0f"/>
          <path d="M442.747 18.9883H423.843V61.9321C423.843 68.411 419.119 72.7334 413.041 72.7334C406.964 72.7334 402.1 68.411 402.1 61.9321V18.9883H383.195V61.9321C383.195 77.868 393.866 89.4815 408.448 89.4815C417.765 89.4815 422.228 85.9713 423.572 83.5441H424.113C423.973 85.0284 423.843 87.0543 423.843 89.7523V103.532H391.028V120.009H419.968C422.246 120.009 424.421 119.103 426.027 117.498L440.236 103.289C441.842 101.683 442.747 99.4986 442.747 97.2301V18.9883Z" fill="white"/>
        </g>
        <defs>
          <clipPath id="clip0_6725_5877">
            <rect width="442.751" height="120" fill="white"/>
          </clipPath>
        </defs>
      </svg>

      {/* Title */}
      <h1 className="text-sm font-medium tracking-widest text-gray-500 uppercase">
        Live Metrics
      </h1>

      {/* Cards */}
      <div className="grid w-full max-w-4xl grid-cols-1 gap-8 md:grid-cols-2">
        {/* MRR Card */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center backdrop-blur">
          <p className="mb-2 text-sm font-medium tracking-wider text-gray-500 uppercase">
            Monthly Recurring Revenue
          </p>
          <p className="text-6xl font-black tracking-tight text-white md:text-7xl">
            {formatMRR(animatedMRR)}
          </p>

          {/* MRR milestone progress */}
          <div className="mt-6">
            <div className="mb-1 flex justify-between text-xs text-gray-600">
              <span>{formatMilestoneMRR(prevMrrMilestone)}</span>
              <span>Next: {formatMilestoneMRR(nextMrrMilestone)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-white transition-all duration-700 ease-out"
                style={{ width: `${Math.min(mrrProgress, 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Subscribers Card */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center backdrop-blur">
          <p className="mb-2 text-sm font-medium tracking-wider text-gray-500 uppercase">
            Active Subscribers
          </p>
          <p className="text-6xl font-black tracking-tight text-white md:text-7xl">
            {animatedSubs.toLocaleString()}
          </p>

          {/* Subscriber milestone progress */}
          <div className="mt-6">
            <div className="mb-1 flex justify-between text-xs text-gray-600">
              <span>{prevSubMilestone.toLocaleString()}</span>
              <span>Next: {nextSubMilestone.toLocaleString()}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-white transition-all duration-700 ease-out"
                style={{ width: `${Math.min(subProgress, 100)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Last milestone badges */}
      <div className="flex gap-4 text-xs text-gray-600">
        {lastMilestoneSubs > 0 && (
          <span className="rounded-full border border-white/10 px-3 py-1">
            Last sub milestone: {lastMilestoneSubs.toLocaleString()}
          </span>
        )}
        {lastMilestoneMrr > 0 && (
          <span className="rounded-full border border-white/10 px-3 py-1">
            Last MRR milestone: {formatMilestoneMRR(lastMilestoneMrr)}
          </span>
        )}
      </div>
    </div>
  );
}
