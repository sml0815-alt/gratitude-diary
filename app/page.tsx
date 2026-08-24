"use client";

import { useEffect, useMemo, useState } from "react";

/** 기록 한 건 */
type Entry = {
  id: string;
  text: string;
  createdAt: string; // ISO 문자열
};

const STORAGE_KEY = "gratitude-entries";
const VISITS_KEY = "gratitude-visits";
const STARTED_KEY = "gratitude-started-at"; // 처음 사용한 날 (yyyy-mm-dd)
const MAX_LENGTH = 100; // PRD: 입력은 최대 100자
const MAX_VISIBLE = 30; // PRD: 한 번에 최근 30개까지만

/** localStorage에서 읽은 값이 기록 형태가 맞는지 확인한다. */
function isEntry(value: unknown): value is Entry {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.text === "string" &&
    typeof v.createdAt === "string"
  );
}

/** 2026-08-24 형식으로 만든다. */
function formatDate(iso: string) {
  const d = new Date(iso);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 같은 날 기록이 여러 개일 때 순서를 알아볼 수 있게 시각을 붙인다. */
function formatTime(iso: string) {
  const d = new Date(iso);
  const hour = String(d.getHours()).padStart(2, "0");
  const minute = String(d.getMinutes()).padStart(2, "0");
  return `${hour}:${minute}`;
}

export default function Home() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState("");
  // 서버에서는 localStorage를 읽을 수 없으므로, 다 읽고 나서 목록을 그린다.
  const [loaded, setLoaded] = useState(false);
  // 접속 횟수. 아직 못 읽었으면 null
  const [visits, setVisits] = useState<number | null>(null);
  // public/profile.jpg가 없으면 이니셜 아바타로 대신한다.
  const [photoOk, setPhotoOk] = useState(false);
  // 오늘 날짜(26년 08월 24일 형식)와 사용 일수. 브라우저에서 계산한 뒤 표시한다.
  const [todayLabel, setTodayLabel] = useState<string | null>(null);
  const [daysUsed, setDaysUsed] = useState<number | null>(null);

  // 오늘 날짜를 만들고, 처음 사용한 날을 기억해 며칠째인지 센다.
  useEffect(() => {
    const now = new Date();
    const yy = String(now.getFullYear()).slice(2);
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    setTodayLabel(`${yy}년 ${mm}월 ${dd}일`);

    try {
      const todayKey = `${now.getFullYear()}-${mm}-${dd}`;
      let started = localStorage.getItem(STARTED_KEY);
      if (!started || !/^\d{4}-\d{2}-\d{2}$/.test(started)) {
        started = todayKey;
        localStorage.setItem(STARTED_KEY, started);
      }
      const [sy, sm, sd] = started.split("-").map(Number);
      const startDate = new Date(sy, sm - 1, sd);
      const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const diff = Math.floor(
        (todayDate.getTime() - startDate.getTime()) / 86400000
      );
      setDaysUsed(diff >= 0 ? diff + 1 : 1); // 시작한 날이 1일 째
    } catch {
      setDaysUsed(null);
    }
  }, []);

  // 사진이 실제로 열리는지 확인한 뒤에만 사진을 보여준다.
  useEffect(() => {
    const probe = new Image();
    probe.onload = () => setPhotoOk(true);
    probe.onerror = () => setPhotoOk(false);
    probe.src = "/profile.jpg";
  }, []);

  // 처음 한 번만 저장된 기록을 불러온다.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) setEntries(parsed.filter(isEntry));
      }
    } catch {
      // 저장된 값이 깨져 있으면 빈 목록으로 시작한다.
    }
    setLoaded(true);
  }, []);

  // 접속 횟수를 센다. 같은 탭에서 새로고침해도 1회로만 친다.
  useEffect(() => {
    try {
      let count = Number(localStorage.getItem(VISITS_KEY) ?? "0");
      if (!Number.isFinite(count) || count < 0) count = 0;
      if (!sessionStorage.getItem("gratitude-visit-counted")) {
        count += 1;
        localStorage.setItem(VISITS_KEY, String(count));
        sessionStorage.setItem("gratitude-visit-counted", "1");
      }
      setVisits(count);
    } catch {
      setVisits(null);
    }
  }, []);

  // 기록이 바뀔 때마다 저장한다.
  useEffect(() => {
    if (!loaded) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  }, [entries, loaded]);

  // 최신순으로 정렬하고, 날짜별로 묶는다.
  const groups = useMemo(() => {
    const sorted = [...entries].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const visible = sorted.slice(0, MAX_VISIBLE);

    const result: { date: string; items: Entry[] }[] = [];
    for (const entry of visible) {
      const date = formatDate(entry.createdAt);
      const last = result[result.length - 1];
      if (last && last.date === date) last.items.push(entry);
      else result.push({ date, items: [entry] });
    }
    return result;
  }, [entries]);

  const trimmed = text.trim();
  const canSave = trimmed.length > 0; // 비었거나 공백뿐이면 저장할 수 없다
  const remaining = MAX_LENGTH - text.length;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;

    const entry: Entry = {
      id: crypto.randomUUID(),
      text: trimmed,
      createdAt: new Date().toISOString(),
    };
    // 덮어쓰지 않고 새 기록으로 추가한다.
    setEntries((prev) => [entry, ...prev]);
    setText(""); // 저장 후 입력칸을 비운다
  }

  return (
    <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-8 px-5 py-12 sm:py-16 lg:flex-row lg:items-start lg:gap-12">
      {/* 왼쪽: 사진. 넓은 화면에서는 왼쪽 패널, 좁은 화면에서는 위에 표시된다. */}
      <aside className="w-full lg:sticky lg:top-16 lg:w-[400px] lg:shrink-0">
        {/* eslint-disable-next-line @next/next/no-img-element -- public 폴더의 정적 사진 한 장이라 img로 충분하다 */}
        <img
          src="/SMLee_26082.jpg"
          alt="Tommy와 동료들"
          className="w-full rounded-2xl border border-line"
        />
        <div className="mt-3 text-center text-sm text-muted lg:text-left">
          <p className="tabular-nums">{todayLabel ?? " "}</p>
          <p className="mt-1">
            감사 일기를 쓴 지{" "}
            <span className="font-semibold text-accent tabular-nums">
              {daysUsed ?? "-"}
            </span>
            일 째
          </p>
        </div>
      </aside>

      <main className="w-full max-w-[640px] flex-1">
      <header className="mb-10 flex items-center gap-4">
        {photoOk ? (
          // eslint-disable-next-line @next/next/no-img-element -- 사진이 없을 때 이니셜로 바꾸는 onError 처리를 위해 img를 쓴다
          <img
            src="/profile.jpg"
            alt="Tommy 프로필 사진"
            width={48}
            height={48}
            className="h-12 w-12 shrink-0 rounded-full border border-line object-cover"
            onError={() => setPhotoOk(false)}
          />
        ) : (
          <div
            aria-hidden
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-lg font-semibold text-white"
          >
            T
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Tommy 감사 일기
          </h1>
          <p className="mt-1 text-sm text-muted">
            오늘 감사했던 일을 한 줄로 남겨보세요.
          </p>
        </div>

        <dl className="shrink-0 text-right text-xs text-muted">
          <div>
            <dt className="sr-only">총 기록 수</dt>
            <dd>
              총 기록{" "}
              <span className="font-semibold text-foreground tabular-nums">
                {loaded ? entries.length : "-"}
              </span>
              개
            </dd>
          </div>
          <div className="mt-1">
            <dt className="sr-only">접속 횟수</dt>
            <dd>
              접속{" "}
              <span className="font-semibold text-foreground tabular-nums">
                {visits ?? "-"}
              </span>
              회
            </dd>
          </div>
        </dl>
      </header>

      <form onSubmit={handleSubmit} className="mb-12">
        <label htmlFor="entry" className="sr-only">
          오늘 감사했던 일
        </label>
        <input
          id="entry"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_LENGTH))}
          maxLength={MAX_LENGTH}
          placeholder="오늘 감사했던 일은 무엇인가요?"
          autoComplete="off"
          className="w-full rounded-lg border border-line bg-white px-4 py-3 text-base outline-none transition-colors placeholder:text-muted/70 focus:border-accent"
        />

        <div className="mt-3 flex items-center justify-between gap-4">
          <span className="text-xs text-muted tabular-nums">
            {remaining}자 남음
          </span>
          <button
            type="submit"
            disabled={!canSave}
            className="rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-text"
          >
            저장
          </button>
        </div>
      </form>

      <section>
        {!loaded ? null : groups.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            아직 기록이 없어요
          </p>
        ) : (
          <div className="space-y-8">
            {groups.map((group) => (
              <div key={group.date}>
                <h2 className="mb-3 text-xs font-medium tracking-wide text-muted tabular-nums">
                  {group.date}
                </h2>
                <ul className="space-y-px">
                  {group.items.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex gap-3 border-t border-line py-3 last:border-b"
                    >
                      <span className="shrink-0 pt-0.5 text-xs text-muted tabular-nums">
                        {formatTime(entry.createdAt)}
                      </span>
                      <p className="break-words text-[15px] leading-relaxed">
                        {entry.text}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            {entries.length > MAX_VISIBLE && (
              <p className="pt-2 text-center text-xs text-muted">
                최근 {MAX_VISIBLE}개만 보여주고 있어요 (전체 {entries.length}개)
              </p>
            )}
          </div>
        )}
      </section>
      </main>
    </div>
  );
}
