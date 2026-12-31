import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { PackageOpen } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import { desktop } from "./store";

const index = "index.json";
const entry = z.object({
  file: z
    .string()
    .max(240)
    .regex(/^[^./\\:\0]+\.webp$/),
  aliases: z.array(z.string()).optional(),
  offsetY: z.number().min(-50).max(50).optional(),
  rotation: z.number().min(-360).max(360).optional(),
  scale: z.number().min(0.25).max(2).optional(),
});
function parse(text: string) {
  const rows = z.record(entry).parse(JSON.parse(text.replace(/^\uFEFF/, "")));
  const matches = new Map(Object.entries(rows));
  for (const row of Object.values(rows))
    for (const alias of row.aliases ?? [])
      if (!matches.has(alias)) matches.set(alias, row);
  return { matches, names: Object.keys(rows) };
}
const empty = parse("{}");
const Catalog = createContext(empty);
export const useGalleryNames = () => useContext(Catalog).names;

type Updates = Record<string, [string, string | null]>;
type Listener = (url: string | null) => void;
const watching = new Map<string, Set<Listener>>();
const cache = new Map<string, string | null>();
const stamps = new Map<string, string>();
let busy = false;
let queued = false;
let catalogChanged: (catalog: typeof empty) => void;
async function refresh() {
  if (!desktop) return;
  if (busy) {
    queued = true;
    return;
  }
  busy = true;
  try {
    const files = [index, ...watching.keys()];
    const known = Object.fromEntries(
      files.map((file) => [file, stamps.get(file) ?? ""]),
    );
    const updates = await invoke<Updates>("gallery", { known });
    for (const [file, [stamp, url]] of Object.entries(updates)) {
      if (file === index) {
        // Keep the last good catalog while an editor is still writing JSON.
        const parsed = url === null ? empty : parse(url);
        catalogChanged(parsed);
      } else {
        if (!watching.has(file)) continue;
        cache.set(file, url);
        watching.get(file)?.forEach((update) => update(url));
      }
      stamps.set(file, stamp);
    }
  } catch (e) {
    console.warn("无法刷新插画库", e);
  } finally {
    busy = false;
    if (queued) {
      queued = false;
      void refresh();
    }
  }
}
export function Gallery({ children }: { children: React.ReactNode }) {
  const [catalog, set] = useState(empty);
  useEffect(() => {
    if (!desktop) {
      void fetch("/illustrations/index.json")
        .then((r) => r.text())
        .then((t) => set(parse(t)))
        .catch(console.warn);
      return;
    }
    catalogChanged = set;
    void refresh();
    const timer = setInterval(refresh, 800);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return <Catalog.Provider value={catalog}>{children}</Catalog.Provider>;
}

export function Art({ name }: { name: string }) {
  const row = useContext(Catalog).matches.get(name.trim());
  const file = row?.file;
  const ref = useRef<HTMLDivElement>(null);
  const [src, set] = useState<{ file: string; url: string | null }>();
  const [broken, fail] = useState<string>();
  useEffect(() => {
    if (!desktop || !file) return;
    const update: Listener = (url) => set({ file, url });
    const stop = () => {
      const listeners = watching.get(file);
      if (listeners?.delete(update) && !listeners.size) {
        watching.delete(file);
        stamps.delete(file);
        cache.delete(file);
      }
    };
    const observer = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) {
          stop();
          set(undefined);
          return;
        }
        const listeners = watching.get(file) ?? new Set<Listener>();
        watching.set(file, listeners);
        listeners.add(update);
        if (cache.has(file)) update(cache.get(file)!);
        else void refresh();
      },
      { root: ref.current?.closest(".grid"), rootMargin: "180px" },
    );
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [file]);
  const url =
    file &&
    (desktop
      ? src?.file === file
        ? src.url
        : null
      : "/illustrations/" + encodeURIComponent(file));
  return (
    <div
      ref={ref}
      className="art"
      style={
        {
          "--offset": (row?.offsetY ?? 0) + "%",
          "--rotation": (row?.rotation ?? 0) + "deg",
          "--scale": row?.scale ?? 1,
        } as React.CSSProperties
      }
    >
      {url && url !== broken ? (
        <img src={url} alt="" loading="lazy" onError={() => fail(url)} />
      ) : (
        <PackageOpen size={64} strokeWidth={1.2} />
      )}
    </div>
  );
}
