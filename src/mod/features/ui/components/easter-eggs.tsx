import { useEffect, useRef, useState } from "react";

const KONAMI = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
];

const EGGS_STYLE = `
  html.maple-april body {
    transform: rotate(180deg);
    transform-origin: 50% 50%;
    transition: transform 900ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .maple-eggs-overlay {
    position: fixed;
    inset: 0;
    z-index: 99980;
    pointer-events: none;
    overflow: hidden;
  }
  .maple-eggs-overlay span {
    position: absolute;
    top: -12%;
    animation: maple-egg-fall linear infinite;
    filter: drop-shadow(0 4px 14px rgba(0, 0, 0, 0.35));
    opacity: 0.9;
  }
  @keyframes maple-egg-fall {
    from { transform: translate3d(0, -10vh, 0) rotate(0deg); }
    to { transform: translate3d(4vw, 118vh, 0) rotate(360deg); }
  }

  html.maple-halloween body::after,
  html.maple-march8 body::after {
    content: "";
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 99979;
  }
  html.maple-halloween body::after {
    background: radial-gradient(ellipse at 50% 0%, rgba(255, 120, 0, 0.16), transparent 55%),
      radial-gradient(ellipse at 10% 100%, rgba(90, 0, 120, 0.18), transparent 50%);
  }
  html.maple-march8 body::after {
    background: radial-gradient(ellipse at 80% 0%, rgba(255, 120, 190, 0.18), transparent 55%),
      radial-gradient(ellipse at 10% 100%, rgba(255, 90, 150, 0.12), transparent 50%);
  }

  @media (prefers-reduced-motion: reduce) {
    html.maple-april body { transition: none; }
    .maple-eggs-overlay span { animation: none; display: none; }
  }
`;

type Egg = { emoji: string; count: number };

function eggForDate(date: Date): Egg | null {
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if (month === 10 && day === 31) return { emoji: "🎃", count: 16 };
  if (month === 3 && day === 8) return { emoji: "🌷", count: 18 };
  return null;
}

function isAprilFools(date: Date): boolean {
  return date.getMonth() + 1 === 4 && date.getDate() === 1;
}

export function EasterEggs() {
  const [egg, setEgg] = useState<Egg | null>(null);
  const [april, setApril] = useState(false);
  const sequence = useRef<string[]>([]);

  useEffect(() => {
    const style = document.createElement("style");
    style.id = "yandex-music-mod-eggs-style";
    style.textContent = EGGS_STYLE;
    document.head.appendChild(style);

    const update = () => {
      const now = new Date();
      setEgg(eggForDate(now));
      setApril(isAprilFools(now));
    };

    update();
    const timer = window.setInterval(update, 60 * 60 * 1000);

    return () => {
      window.clearInterval(timer);
      style.remove();
      document.documentElement.classList.remove("maple-april", "maple-halloween", "maple-march8");
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("maple-april", april);
    document.documentElement.classList.toggle("maple-halloween", egg?.emoji === "🎃");
    document.documentElement.classList.toggle("maple-march8", egg?.emoji === "🌷");

    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === "Escape" && april) {
        setApril(false);
        return;
      }

      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      sequence.current = [...sequence.current, key].slice(-12);

      const buffer = sequence.current;
      const arrowMatch = buffer.slice(-KONAMI.length).join("|") === KONAMI.join("|");
      const wordMatch = buffer.slice(-6).join("") === "konami";

      if (arrowMatch || wordMatch) {
        sequence.current = [];
        celebrate();
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [april, egg]);

  return (
    <>
      {egg && (
        <div className="maple-eggs-overlay" aria-hidden>
          {Array.from({ length: egg.count }).map((_, index) => (
            <span
              key={index}
              style={{
                left: `${(index * 37 + 11) % 100}%`,
                fontSize: `${18 + (index % 4) * 7}px`,
                animationDuration: `${9 + (index % 5) * 3}s`,
                animationDelay: `${(index % 7) * 1.4}s`,
              }}
            >
              {egg.emoji}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function celebrate(): void {
  playChime();

  // Открываем сразу, пока активно нажатие клавиши — иначе браузер может заблокировать окно.
  window.open("https://george5556.github.io/YandexMusicBetaMod/", "_blank", "noopener,noreferrer");

  const canvas = document.createElement("canvas");
  canvas.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:99999";
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return;
  }

  const colors = ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#c77dff"];
  const particles = Array.from({ length: 160 }).map(() => ({
    x: canvas.width / 2 + (Math.random() - 0.5) * 200,
    y: canvas.height / 2 + (Math.random() - 0.5) * 120,
    vx: (Math.random() - 0.5) * 14,
    vy: -6 - Math.random() * 10,
    size: 5 + Math.random() * 7,
    color: colors[Math.floor(Math.random() * colors.length)],
    rotation: Math.random() * Math.PI,
  }));

  const start = performance.now();
  const duration = 3800;

  const frame = (now: number) => {
    const elapsed = now - start;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const particle of particles) {
      particle.vy += 0.22;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.rotation += 0.12;

      ctx.save();
      ctx.translate(particle.x, particle.y);
      ctx.rotate(particle.rotation);
      ctx.fillStyle = particle.color;
      ctx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size * 0.6);
      ctx.restore();
    }

    if (elapsed < duration) {
      requestAnimationFrame(frame);
    } else {
      canvas.remove();
    }
  };

  requestAnimationFrame(frame);
}

function playChime(): void {
  try {
    const audio = new AudioContext();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((frequency, index) => {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, audio.currentTime + 0.02 + index * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.5 + index * 0.09);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(audio.currentTime + index * 0.09);
      oscillator.stop(audio.currentTime + 0.7 + index * 0.09);
    });
    setTimeout(() => void audio.close(), 1500);
  } catch {
    // звук не критичен
  }
}
