import { wheelMotion } from "./scroll";
import React, { useLayoutEffect, useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  Settings,
  Plus,
  X,
  Funnel,
  Minus,
  FolderOpen,
  ChevronRight,
  PackageOpen,
} from "lucide-react";
import {
  Item,
  names,
  places,
  categories,
  categoryOf,
  packages,
  types,
  units,
  groups,
  cardKey as key,
  cards,
  count,
  stats,
  deadline,
  due,
  state,
  stamp,
  fresh,
  schema,
  time,
  display,
} from "./model";
import { useStore, change, desktop, sync, relocate } from "./store";
import "./style.css";
type Edit = { item: Item; initial?: Item };
const labels = ["低", "中", "高"];
function Art({ name }: { name: string }) {
  const i = names.findIndex((n) => name.includes(n));
  return i < 0 ? (
    <div className="fallback">
      <PackageOpen size={64} strokeWidth={1.2} />
    </div>
  ) : (
    <div
      className="art"
      style={{
        backgroundPosition:
          ((i % 4) * 100) / 3 + "% " + (Math.floor(i / 4) * 100) / 3 + "%",
      }}
    />
  );
}
function SaltShaker() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d="M6.5 8V6a5.5 3.8 0 0 1 11 0v2zM7 8 4.9 19a2 2 0 0 0 2 2.4h10.2a2 2 0 0 0 2-2.4L17 8M9.4 12l-.6 5.5m5.8-5.5.6 5.5" />
      <path d="M10 5.4h.1m3.8 0h.1" />
    </svg>
  );
}
function Open() {
  return (
    <svg
      className="open"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.65"
    >
      <title>已开封</title>
      <ellipse cx="13" cy="15" rx="10" ry="3" />
      <path d="M3 15v11c0 4 20 4 20 0V15M24 7l2-3m1 7 3-1" />
      <ellipse cx="11" cy="8" rx="10" ry="3" transform="rotate(-35 11 8)" />
    </svg>
  );
}
function SealedBar({
  batch,
  edit,
  extra = false,
}: {
  batch: Item;
  edit: (b: Item) => void;
  extra?: boolean;
}) {
  const status = state(batch);
  const label =
    batch.name +
    " · 未开封 · " +
    (status === "soon" ? "临期 · " : status === "expired" ? "已过期 · " : "") +
    due(batch);
  return (
    <button
      className={["sealed-bar", status, extra ? "reserve" : ""].join(" ")}
      aria-label={label}
      title={label}
      onClick={() => edit(batch)}
    />
  );
}
function Card({
  g,
  reserve,
  filtered,
  edit,
  apply,
  drag,
}: {
  g: Item[];
  reserve?: Item;
  filtered: boolean;
  edit: (b: Item) => void;
  apply: (a: Item[], before?: Item) => void;
  drag: React.HTMLAttributes<HTMLElement>;
}) {
  const b = g[0],
    { n, max, level } = stats(g),
    sealed = b.pack === "未开封",
    numeric = b.mode === "数量";
  const before = useRef<Item | undefined>(undefined);
  const set = (v: number) => {
    if (Number.isInteger(v) && v >= 0 && v <= max && v !== n)
      apply(count(g, v));
  };
  return (
    <article
      className={sealed && !filtered ? "" : state(b)}
      draggable
      {...drag}
    >
      <button
        className="face"
        onClick={() => edit(b)}
        title={b.name + " · " + b.location + " · " + b.pack + " · " + due(b)}
      >
        {b.pack === "已开封" && <Open />}
        <Art name={b.name} />
        <strong>{b.name}</strong>
      </button>
      <div className={"gauge " + (numeric ? "numeric" : "")}>
        <div className="bars">
          {sealed ? (
            <SealedBar batch={b} edit={edit} />
          ) : (
            labels.map((l, i) => (
              <button
                key={l}
                aria-label={b.name + " " + l}
                title={numeric ? undefined : i === 0 ? "低 · 双击用完" : l}
                className={i < level ? "full" : ""}
                onClick={(e) => {
                  if (numeric || e.detail > 1) return;
                  before.current = b;
                  apply([{ ...b, remaining: i + 1 }]);
                }}
                onDoubleClick={() => {
                  if (!numeric && i === 0)
                    apply([{ ...b, remaining: 0 }], before.current);
                }}
              />
            ))
          )}
        </div>
        {numeric && (
          <div className="counter">
            <button aria-label="减少" onClick={() => set(n - 1)}>
              <Minus />
            </button>
            <input
              aria-label="剩余数量"
              key={n}
              defaultValue={n}
              inputMode="numeric"
              onFocus={(e) => e.target.select()}
              onBlur={(e) => {
                const v = e.target.value.trim();
                e.target.value = String(n);
                if (v) set(Number(v));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <button
              aria-label="增加"
              disabled={n === max}
              onClick={() => set(n + 1)}
            >
              <Plus />
            </button>
          </div>
        )}
      </div>
      {reserve && <SealedBar batch={reserve} edit={edit} extra />}
    </article>
  );
}
function Options({
  choices,
  value,
  onPick,
}: {
  choices: readonly string[];
  value: string;
  onPick: (s: any) => void;
}) {
  return (
    <div className="options">
      {choices.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={s === value}
          onClick={() => onPick(s)}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
function Panel({
  edit,
  items,
  close,
  save,
  select,
}: {
  edit: Edit;
  items: Item[];
  close: () => void;
  save: (b: Item) => void;
  select: (b: Item) => void;
}) {
  const [b, set] = useState(edit.item),
    [error, warn] = useState("");
  const patch = (p: Partial<Item>) => {
    set({ ...b, ...p });
    warn("");
  };
  const valid = schema.safeParse({ schema_version: 1, items: [b] });
  const short = b.type === "短保",
    numeric = b.mode === "数量";
  const siblings = edit.initial
    ? groups(items).find((g) => g.some((i) => i.id === b.id)) || []
    : [];
  const stale =
    edit.initial &&
    JSON.stringify(items.find((i) => i.id === b.id)) !==
      JSON.stringify(edit.initial);
  function commit(next = b) {
    if (stale) return;
    const v = schema.safeParse({ schema_version: 1, items: [next] });
    if (!v.success) {
      warn(!b.name.trim() ? "请输入食品名称" : v.error.issues[0].message);
      return;
    }
    save(v.data.items[0]);
  }
  function date(field: "produced" | "expires" | "opened_at", clock: boolean) {
    const v = b[field];
    return (
      <span className="date">
        {v ? display(time(v), clock) : "选择日期"}
        <input
          aria-label={field}
          type={clock ? "datetime-local" : "date"}
          value={v ? stamp(time(v), clock) : ""}
          onClick={(e) => {
            if (e.isTrusted) e.currentTarget.showPicker?.();
          }}
          onChange={(e) => patch({ [field]: e.target.value || undefined })}
        />
        {v && field !== "opened_at" && (
          <button
            aria-label="清除日期"
            onClick={(e) => {
              e.preventDefault();
              patch({ [field]: undefined });
            }}
          >
            ×
          </button>
        )}
      </span>
    );
  }
  function duration(open = false) {
    const field = open ? "open_duration" : "duration",
      unit = open ? "open_unit" : "unit";
    return (
      <span>
        <input
          type="number"
          min={1}
          placeholder="选填"
          value={b[field] ?? ""}
          onChange={(e) =>
            patch({
              [field]: Number(e.target.value) || undefined,
              [unit]: b[unit] || "天",
            })
          }
        />
        <select
          value={b[unit] || "天"}
          onChange={(e) => patch({ [unit]: e.target.value })}
        >
          {units.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </span>
    );
  }
  return (
    <>
      <h2>
        {edit.initial ? "食品详情" : "添加食品"}
        <button onClick={() => (edit.initial && !stale ? commit() : close())}>
          <X />
        </button>
      </h2>
      <Art name={b.name} />
      <label>
        名称
        <input
          placeholder="食品名称"
          autoFocus={!edit.initial}
          list="past"
          maxLength={60}
          value={b.name}
          onChange={(e) => {
            const name = e.target.value,
              prev = items.find((i) => i.name === name);
            if (!edit.initial && prev)
              patch({
                name,
                location: prev.location,
                mode: prev.mode,
                remaining: prev.total,
                total: prev.total,
                type: prev.type,
                duration: prev.duration,
                unit: prev.unit,
                pack: prev.pack === "无包装" ? "无包装" : "未开封",
                opened_at: undefined,
                open_duration: prev.open_duration,
                open_unit: prev.open_unit,
              });
            else patch({ name });
          }}
        />
      </label>
      <datalist id="past">
        {[...new Set([...items.map((i) => i.name), ...names])].map((n) => (
          <option key={n}>{n}</option>
        ))}
      </datalist>
      <div className="row">
        分类
        <Options
          choices={categories}
          value={categoryOf(b)}
          onPick={(category) => patch({ category })}
        />
      </div>
      <div className="row">
        储存
        <Options
          choices={places}
          value={b.location}
          onPick={(location) => patch({ location })}
        />
      </div>
      <div className="row">
        库存
        <Options
          choices={["余量", "数量"]}
          value={b.mode}
          onPick={(mode) => {
            if (mode !== b.mode)
              patch({
                mode,
                total: numeric ? 3 : 1,
                remaining: numeric ? 3 : 1,
              });
          }}
        />
      </div>
      {numeric ? (
        <>
          <label>
            总数
            <input
              type="number"
              min={1}
              value={b.total || ""}
              onChange={(e) => {
                const total = +e.target.value;
                patch({
                  total,
                  ...(!edit.initial && b.remaining === b.total
                    ? { remaining: total }
                    : {}),
                });
              }}
            />
          </label>
          <label>
            剩余
            <span>
              <button
                onClick={() =>
                  patch({ remaining: Math.max(0, b.remaining - 1) })
                }
              >
                −
              </button>
              <input
                type="number"
                min={0}
                max={b.total}
                value={b.remaining}
                onChange={(e) => patch({ remaining: +e.target.value })}
              />
              <button
                disabled={b.remaining >= b.total}
                onClick={() => patch({ remaining: b.remaining + 1 })}
              >
                ＋
              </button>
            </span>
          </label>
        </>
      ) : (
        b.pack !== "未开封" && (
          <div className="row">
            余量
            <Options
              choices={labels}
              value={labels[b.remaining - 1]}
              onPick={(v) => patch({ remaining: labels.indexOf(v) + 1 })}
            />
          </div>
        )
      )}
      <div className="row">
        保质期
        <Options
          choices={types}
          value={b.type}
          onPick={(type) =>
            patch({
              type,
              ...(type !== b.type
                ? {
                    produced: undefined,
                    expires: undefined,
                    duration: undefined,
                    unit: undefined,
                  }
                : {}),
            })
          }
        />
      </div>
      {b.type !== "无明确日期" && (
        <>
          {!(b.duration && b.expires && !b.produced) && (
            <label>生产时间{date("produced", short)}</label>
          )}
          {!(b.produced && b.expires) && <label>保质时长{duration()}</label>}
          {!(b.produced && b.duration) && (
            <label>到期时间{date("expires", short)}</label>
          )}
          {short && <small>只知道日期时，可填写当天 23:59</small>}
        </>
      )}
      <div className="row">
        包装
        <Options
          choices={packages}
          value={b.pack}
          onPick={(pack) =>
            patch({
              pack,
              opened_at: pack === "已开封" ? b.opened_at || stamp() : undefined,
              remaining: pack === "未开封" && !numeric ? 3 : b.remaining,
            })
          }
        />
      </div>
      {b.pack === "已开封" && (
        <>
          <label>开封时间{date("opened_at", true)}</label>
          <label>开封后期限{duration(true)}</label>
        </>
      )}
      {valid.success && Number.isFinite(deadline(b).end) && (
        <small>
          当前到期时间　{due(b)}
          {b.expires && !b.produced && !b.duration
            ? " · 按录入时间估算临期"
            : ""}
          {b.expires && b.duration
            ? " · 推算生产时间 " + display(deadline(b).start, short)
            : ""}
        </small>
      )}
      <label>
        备注
        <input
          value={b.note || ""}
          placeholder="选填"
          onChange={(e) => patch({ note: e.target.value })}
        />
      </label>
      {siblings.length > 1 && (
        <>
          <h3>批次</h3>
          {siblings.map((i) => (
            <button
              className="batch"
              key={i.id}
              disabled={i.id === b.id}
              onClick={() => {
                if (!stale && valid.success) {
                  commit();
                  select(i);
                } else warn("请先完成当前批次");
              }}
            >
              {due(i)}{" "}
              <span>
                {numeric ? i.remaining + " 个" : labels[i.remaining - 1]}
                <ChevronRight />
              </span>
            </button>
          ))}
          <small>优先消耗最早到期的批次，正在编辑选中批次</small>
        </>
      )}
      {stale && <p>这条记录已在外部更改。请关闭后重新打开。</p>}
      {error && <p role="alert">{error}</p>}
      <button
        id="submit"
        disabled={!!stale}
        className="primary"
        onClick={() => commit()}
      >
        {edit.initial ? "完成" : "添加"}
      </button>
      {edit.initial && (
        <button
          className="used"
          disabled={!!stale}
          onClick={() => commit({ ...edit.initial!, remaining: 0 })}
        >
          标记本批已用完
        </button>
      )}
    </>
  );
}
function Preferences({
  moving,
  setMoving,
}: {
  moving: boolean;
  setMoving: (v: boolean) => void;
}) {
  const [dir, setDir] = useState(""),
    [target, choose] = useState("");
  useEffect(() => {
    if (desktop)
      invoke<string>("data_directory")
        .then(setDir)
        .catch((e) => warn(String(e)));
  }, []);
  async function pickDirectory() {
    warn("");
    try {
      const next = await invoke<string | null>("choose_directory");
      if (next === dir) warn("已在使用这个目录");
      else if (next) choose(next);
    } catch (e) {
      warn(String(e));
    }
  }
  async function migrate() {
    setMoving(true);
    warn("");
    try {
      const cleaned = await relocate(target);
      setDir(target);
      warn(
        cleaned
          ? "迁移完成。请让外部智能体改用新目录。"
          : "已切换到新目录。旧目录仍有文件，请核对后再处理。",
      );
    } catch (e) {
      warn("迁移未完成 · " + String(e));
    } finally {
      choose("");
      setMoving(false);
    }
  }
  const [auto, set] = useState(false),
    [msg, warn] = useState("");
  function startup(enabled?: boolean) {
    if (desktop)
      invoke<boolean>("startup", { enabled })
        .then(set)
        .catch((e) => warn(String(e)));
  }
  useEffect(() => startup(), []);
  return (
    <>
      <h2>设置</h2>
      <label>
        开机自动启动
        <input
          type="checkbox"
          disabled={!desktop}
          checked={auto}
          onChange={(e) => startup(e.target.checked)}
        />
      </label>
      <button
        className="batch"
        disabled={!desktop}
        onClick={() => invoke("folder").catch((e) => warn(String(e)))}
      >
        打开数据目录
        <FolderOpen />
      </button>
      {desktop && (
        <section className="directory">
          <div className="path">{dir}</div>
          {target ? (
            <>
              <h3>迁移到</h3>
              <div className="path">{target}</div>
              <p>
                将移动库存、智能体说明和全部备份。请先暂停外部智能体写入，迁移后更新其访问路径。
              </p>
              <div className="actions">
                <button disabled={moving} onClick={() => choose("")}>
                  取消
                </button>
                <button className="primary" disabled={moving} onClick={migrate}>
                  {moving ? "正在迁移…" : "确认迁移"}
                </button>
              </div>
            </>
          ) : (
            <button className="change-dir" onClick={pickDirectory}>
              更改目录
              <ChevronRight />
            </button>
          )}
        </section>
      )}
      {msg && <p role="status">{msg}</p>}
      <p>
        {desktop
          ? "库存文件 inventory.json 与智能体说明在同一目录。关闭窗口后仍在托盘运行，右键托盘图标可退出。"
          : "浏览器预览仅使用本地缓存。"}
      </p>
    </>
  );
}
function App() {
  const { items, error, ready, conflict } = useStore();
  const [place, filter] = useState("全部"),
    [seasoning, setSeasoning] = useState(false),
    [sealed, toggle] = useState(false),
    [query, search] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [panel, open] = useState<Edit | "settings" | null>(null);
  const [undo, restore] = useState<{
    old: Item[];
    next: Item[];
    name: string;
  } | null>(null);
  const [now, tick] = useState(Date.now()),
    [alert, notify] = useState("");
  const grid = useRef<HTMLDivElement>(null),
    drag = useRef("");
  const category = seasoning ? "调味料" : "食材";
  const all = cards(
    items.filter((b) => categoryOf(b) === category),
    sealed,
  );
  const visible = all.filter(
    ({ main: [b] }) =>
      (place === "全部" || b.location === place) &&
      b.name.includes(query?.trim() || ""),
  );
  useLayoutEffect(() => {
    if (grid.current && !panel) return wheelMotion(grid.current);
  }, [place, sealed, query, seasoning, visible.length, !!panel]);
  useLayoutEffect(() => {
    grid.current?.scrollTo(0, 0);
  }, [place, sealed, query, seasoning]);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 15000);
    const keydown = (e: KeyboardEvent) => {
      if (moving) return;
      if (e.key === "Escape") {
        if (panel) open(null);
        else search(null);
      }
      if (e.ctrlKey && e.key === "f") {
        e.preventDefault();
        search("");
      }
    };
    window.addEventListener("keydown", keydown);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", keydown);
    };
  }, [panel, moving]);
  useEffect(() => {
    const overdue = items.filter(
      (b) =>
        b.remaining &&
        state(b, now) === "expired" &&
        !localStorage.getItem("seen" + b.id + deadline(b).end),
    );
    if (overdue.length) {
      notify([...new Set(overdue.map((b) => b.name))].join("、") + " 已过期");
      for (const b of overdue)
        localStorage.setItem("seen" + b.id + deadline(b).end, "1");
    }
  }, [items, now]);
  useEffect(() => {
    if (undo) {
      const id = setTimeout(() => restore(null), 5000);
      return () => clearTimeout(id);
    }
  }, [undo]);
  function apply(changes: Item[], before?: Item) {
    const next = items.map((i) => changes.find((c) => c.id === i.id) || i);
    for (const c of changes) if (!next.some((i) => i.id === c.id)) next.push(c);
    if (changes.some((c) => !c.remaining))
      restore({
        old: items
          .filter((i) => changes.some((c) => c.id === i.id))
          .map((i) => (before?.id === i.id ? before : i)),
        next: changes,
        name: changes[0].name,
      });
    change(next);
  }
  function move(target: string) {
    const order = visible.map(({ main }) => key(main[0])),
      from = order.indexOf(drag.current),
      to = order.indexOf(target);
    if (from < 0 || to === from) return;
    order.splice(to, 0, ...order.splice(from, 1));
    const queue = order.flatMap((k) =>
      items.filter((i) => i.remaining && key(i) === k),
    );
    change(
      items.map((i) =>
        i.remaining && order.includes(key(i)) ? queue.shift()! : i,
      ),
    );
  }
  const select = (b: Item) => open({ item: b, initial: b });
  return (
    <main>
      <header>
        <h1>
          MyLarder
          <svg viewBox="0 0 40 40" fill="#457835">
            <path d="M18 21Q1 21 1 4Q18 3 18 21M20 18Q22 1 39 5Q35 20 20 18M19 18Q22 31 11 37Q26 35 21 17" />
          </svg>
        </h1>
        {query !== null ? (
          <input
            autoFocus
            placeholder="搜索食品"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        ) : null}
        <button
          aria-label="搜索"
          onClick={() => search(query === null ? "" : null)}
        >
          {query === null ? <Search /> : <X />}
        </button>
        <button aria-label="设置" onClick={() => open("settings")}>
          <Settings />
        </button>
        <button
          aria-label="添加食品"
          className="add"
          onClick={() => open({ item: { ...fresh(), category } })}
        >
          <Plus />
        </button>
      </header>
      <nav>
        {["全部", ...places].map((p) => (
          <button key={p} aria-pressed={place === p} onClick={() => filter(p)}>
            {p}
          </button>
        ))}
        <button
          className="filter"
          aria-pressed={seasoning}
          onClick={() => setSeasoning(!seasoning)}
        >
          <SaltShaker />
          调味料
        </button>
        <button
          className="filter"
          aria-pressed={sealed}
          onClick={() => toggle(!sealed)}
        >
          <Funnel />
          未开封
        </button>
      </nav>
      {alert && (
        <button className="notice" onClick={() => notify("")}>
          {alert}　×
        </button>
      )}
      <div
        className="grid"
        ref={grid}
        onDragOver={(e) => {
          e.preventDefault();
          if (e.clientX < 70) e.currentTarget.scrollLeft -= 24;
          if (e.clientX > innerWidth - 70) e.currentTarget.scrollLeft += 24;
        }}
      >
        {visible.map(({ main: g, reserve }) => (
          <Card
            key={key(g[0])}
            g={g}
            edit={select}
            reserve={reserve}
            filtered={sealed}
            apply={apply}
            drag={{
              onDragStart: (e) => {
                drag.current = key(g[0]);
                e.dataTransfer.setData("text/plain", g[0].name);
              },
              onDragEnd: () => (drag.current = ""),
              onDrop: (e) => {
                e.preventDefault();
                move(key(g[0]));
              },
            }}
          />
        ))}
      </div>
      {!visible.length && (
        <div className="empty">
          {ready ? "这里还没有食品" : "正在读取库存…"}
        </div>
      )}
      {panel && (
        <div
          className="veil"
          onMouseDown={(e) => {
            if (!moving && e.target === e.currentTarget) {
              if (panel !== "settings" && panel.initial)
                document.getElementById("submit")?.click();
              else open(null);
            }
          }}
        >
          <aside>
            {panel === "settings" ? (
              <>
                <button
                  disabled={moving}
                  className="close"
                  onClick={() => open(null)}
                >
                  <X />
                </button>
                <Preferences moving={moving} setMoving={setMoving} />
              </>
            ) : (
              <Panel
                key={panel.item.id}
                edit={panel}
                items={items}
                select={select}
                close={() => open(null)}
                save={(b) => {
                  const old = panel.initial;
                  // Move both opened and sealed batches together when reclassifying a card.
                  const others =
                    old && categoryOf(old) !== categoryOf(b)
                      ? items
                          .filter(
                            (i) =>
                              i.id !== old.id &&
                              i.remaining &&
                              key(i) === key(old),
                          )
                          .map((i) => ({ ...i, category: categoryOf(b) }))
                      : [];
                  apply([b, ...others]);
                  open(null);
                }}
              />
            )}
          </aside>
        </div>
      )}
      {undo && (
        <div className="toast">
          已更新{undo.name}库存
          <button
            onClick={() => {
              if (
                undo.next.every(
                  (b) =>
                    JSON.stringify(items.find((i) => i.id === b.id)) ===
                    JSON.stringify(
                      schema.parse({ schema_version: 1, items: [b] }).items[0],
                    ),
                )
              )
                apply(undo.old);
              else notify("库存已变更，无法撤销");
              restore(null);
            }}
          >
            撤销
          </button>
        </div>
      )}
      {(error || conflict) && (
        <div className="toast">
          {error || (
            <>
              同一批次有两处修改
              <button onClick={() => sync("local")}>保留我的</button>
              <button onClick={() => sync("disk")}>采用文件</button>
            </>
          )}
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
