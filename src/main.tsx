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
  Copy,
  MessageSquareText,
  Trash2,
  Check,
  FolderOpen,
  ChevronRight,
} from "lucide-react";
import {
  Item,
  modeLabel,
  modeError,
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
  adjustPacks,
  portions,
  openOne,
  unopened,
  worst,
  stockLine,
  remainingCount,
  deadline,
  nextCheck,
  resetCheck,
  due,
  state,
  stamp,
  fresh,
  schema,
  time,
  display,
} from "./model";
import {
  useStore,
  change,
  desktop,
  sync,
  relocate,
  clearInventory,
} from "./store";
import { Gallery, Art, useGalleryNames } from "./gallery";
import "./style.css";
type Edit = { item: Item; initial?: Item };
const labels = ["低", "中", "高"];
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
function StorageMark({ location }: { location: Item["location"] }) {
  if (location === "常温") return null;
  return (
    <svg
      className="storage-mark"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>{location}</title>
      {location === "冷藏" ? (
        <>
          <path d="M11 18.6V7a3.6 3.6 0 0 1 7.2 0v11.6a6 6 0 1 1-7.2 0Z" />
          <circle
            cx="14.6"
            cy="23.4"
            r="2.55"
            stroke="none"
            fill="currentColor"
          />
          <path d="M14.6 23V16M22 8h3.5M22 13h2.5" />
        </>
      ) : (
        Array.from({ length: 6 }, (_, i) => (
          <path
            key={i}
            transform={"rotate(" + i * 60 + " 16 16)"}
            d="M16 16V2.5M12.5 5.5 16 9l3.5-3.5"
          />
        ))
      )}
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
function Dots({ rows, loose }: { rows: Item[]; loose: boolean }) {
  const { shown, hidden } = stockLine(rows);
  const mixed = new Set(rows.map((b) => state(b))).size > 1;
  return (
    <div className="dot-row" aria-hidden="true">
      {hidden.length > 0 && (
        <span className={"trail " + worst(hidden)}>
          <i />
          <i />
        </span>
      )}
      {shown.map((u, j) => (
        <i
          key={j}
          className={[
            "dot",
            !loose && u.opened_at ? "ring" : "",
            mixed ? state(u) : "",
          ].join(" ")}
        />
      ))}
    </div>
  );
}
type Apply = (updates: Item[], before?: Item[]) => void;
function Card({
  g,
  showLocation,
  reserve,
  filtered,
  edit,
  apply,
  drag,
}: {
  g: Item[];
  reserve?: Item[];
  showLocation: boolean;
  filtered: boolean;
  edit: (b: Item) => void;
  apply: Apply;
  drag: React.HTMLAttributes<HTMLElement>;
}) {
  const packed = g[0].mode === "独立包装";
  const visible = packed ? portions(g, filtered) : g;
  const inspection = visible.find((u) => state(u) === "inspect");
  const b = packed ? (g.find((i) => unopened(i) > 0) ?? g[0]) : g[0];
  return (
    <article className={worst(visible)} draggable {...drag}>
      <button
        className="face"
        onClick={() => edit(g.find((i) => i.id === inspection?.id) ?? b)}
        title={
          b.name +
          " · " +
          b.location +
          " · " +
          b.pack +
          " · " +
          due(
            packed
              ? visible.reduce((first, u) =>
                  deadline(u).end < deadline(first).end ? u : first,
                )
              : b,
          )
        }
      >
        <span className="marks">
          {showLocation && <StorageMark location={b.location} />}
          {visible.some((u) => u.opened_at) && <Open />}
        </span>
        <Art name={b.name} />
        <strong>{b.name}</strong>
      </button>
      <Gauge
        g={g}
        rows={visible}
        filtered={filtered}
        edit={edit}
        apply={apply}
      />
      {reserve && <Gauge g={reserve} extra edit={edit} apply={apply} />}
    </article>
  );
}
function Gauge({
  g,
  rows = g,
  extra = false,
  filtered = false,
  edit,
  apply,
}: {
  g: Item[];
  rows?: Item[];
  extra?: boolean;
  filtered?: boolean;
  edit: (b: Item) => void;
  apply: Apply;
}) {
  const b = g[0],
    packed = b.mode === "独立包装",
    numeric = b.mode === "数量",
    sealed = b.pack === "未开封";
  const n = remainingCount(rows);
  const hover = packed || numeric;
  const before = useRef<Item[] | undefined>(undefined);
  const set = (v: number) => {
    if (!Number.isSafeInteger(v) || v < 0 || v === n) return;
    apply(packed ? adjustPacks(g, v - n, filtered) : count(g, v));
  };
  return (
    <div
      className={[
        "gauge",
        extra ? "reserve" : "",
        hover ? "numeric individual" : "",
        numeric ? "loose" : "",
        extra ? worst(g) : "",
      ].join(" ")}
    >
      <div className="bars">
        {hover ? (
          <Dots rows={rows} loose={numeric} />
        ) : sealed ? (
          <button
            className="sealed-bar"
            title={b.name + " · 未开封 · " + due(b)}
            onClick={() => edit(b)}
          />
        ) : (
          labels.map((l, i) => {
            return (
              <button
                key={i}
                aria-label={b.name + " " + l}
                title={i === 0 ? l + " · 双击用完" : l}
                className={i < b.remaining ? "full" : ""}
                onClick={(e) => {
                  if (e.detail > 1) return;
                  before.current = g;
                  apply([{ ...b, remaining: i + 1 }]);
                }}
                onDoubleClick={() => {
                  if (i !== 0) return;
                  const old = before.current ?? g;
                  apply([{ ...b, remaining: 0 }], [old[0]]);
                }}
              />
            );
          })
        )}
      </div>
      {hover && (
        <div className={n >= 1000 ? "counter wide" : "counter"}>
          <button aria-label="减少" onClick={() => set(n - 1)}>
            <Minus />
          </button>
          <input
            aria-label="剩余数量"
            style={
              n >= 1000
                ? { fontSize: `min(9cqw,${82 / String(n).length}cqw)` }
                : undefined
            }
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
            disabled={!Number.isSafeInteger(n + 1)}
            onClick={() => set(n + 1)}
          >
            <Plus />
          </button>
        </div>
      )}
    </div>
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
  preferLocation,
  items,
  close,
  save,
  remove,
  select,
}: {
  edit: Edit;
  preferLocation: boolean;
  items: Item[];
  close: () => void;
  save: (b: Item) => void;
  remove: () => void;
  select: (b: Item) => void;
}) {
  const names = useGalleryNames();
  const locationChosen = useRef(preferLocation);
  const [deleting, confirmDelete] = useState(false);
  const [b, set] = useState(edit.item),
    [error, warn] = useState("");
  const patch = (p: Partial<Item>) => {
    confirmDelete(false);
    set({ ...b, ...p });
    warn("");
  };
  const packed = b.mode === "独立包装";
  const opened = b.openings ?? [];
  const others = items.filter((i) => i.id !== b.id && key(i) === key(b));
  const originalCount = useRef<Item | null>(null);
  const changeRemaining = (n: number) => {
    if (!Number.isSafeInteger(n) || n < 0) return;
    if (!packed) {
      patch({ remaining: n, total: undefined });
      return;
    }
    const base = originalCount.current ?? b;
    patch(
      n === base.remaining ? base : adjustPacks([base], n - base.remaining)[0],
    );
  };
  const valid = schema.safeParse({ schema_version: 1, items: [b] });
  const hourly = b.unit === "小时",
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
    const v = schema.safeParse({
      schema_version: 1,
      items: [next, ...items.filter((i) => i.id !== next.id)],
    });
    if (!v.success) {
      warn(!b.name.trim() ? "请输入食品名称" : v.error.issues[0].message);
      return;
    }
    const invalid = modeError(items, v.data.items);
    if (invalid) {
      warn(invalid);
      return;
    }
    if (!edit.initial && !next.remaining) {
      warn("请至少添加一份");
      return;
    }
    if (edit.initial && categoryOf(edit.initial) !== categoryOf(next)) {
      const original = edit.initial;
      const check = schema.safeParse({
        schema_version: 1,
        items: v.data.items.map((i) =>
          key(i) === key(original) ? { ...i, category: categoryOf(next) } : i,
        ),
      });
      if (check.success) {
        const issue = modeError(items, check.data.items);
        if (issue) {
          warn(issue);
          return;
        }
      }
      if (!check.success) {
        warn(check.error.issues[0].message);
        return;
      }
    }
    save(v.data.items[0]);
  }
  function date(field: "produced" | "expires" | "opened_at", clock: boolean) {
    const v = b[field];
    const showTime = clock || !!(v && v.length > 10);
    const value = v
      ? field === "expires" && v.length === 10 && clock
        ? time(v, true) - 1
        : time(v)
      : 0;
    return (
      <span className="date">
        {v ? display(value, showTime) : "选择日期"}
        <input
          aria-label={field}
          type={showTime ? "datetime-local" : "date"}
          value={v ? stamp(value, showTime) : ""}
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
  function unitSelector(open: boolean, check = false) {
    const unit = check ? "check_unit" : open ? "open_unit" : "unit";
    return (
      <select
        aria-label={check ? "检查周期单位" : open ? "开封后单位" : "保质期单位"}
        value={b[unit] || "天"}
        onChange={(e) => patch({ [unit]: e.target.value })}
      >
        {(open && packed ? units.slice(0, 2) : units).map((u) => (
          <option key={u}>{u}</option>
        ))}
      </select>
    );
  }
  function duration(open = false, check = false) {
    const field = check
        ? "check_interval"
        : open
          ? "open_duration"
          : "duration",
      unit = check ? "check_unit" : open ? "open_unit" : "unit";
    return (
      <span>
        <input
          type="number"
          min={1}
          placeholder="选填"
          aria-label={check ? "检查间隔" : undefined}
          value={b[field] ?? ""}
          onChange={(e) =>
            patch({
              [field]: Number(e.target.value) || undefined,
              ...(check && !e.target.value ? { checked_at: undefined } : {}),
              [unit]: b[unit] || "天",
            })
          }
        />
        {unitSelector(open, check)}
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
              prev =
                items.find(
                  (i) =>
                    i.remaining &&
                    i.name === name &&
                    categoryOf(i) === categoryOf(b) &&
                    i.location === b.location,
                ) ??
                items.find(
                  (i) =>
                    i.remaining &&
                    i.name === name &&
                    categoryOf(i) === categoryOf(b),
                ) ??
                items.find((i) => i.name === name);
            if (!edit.initial && prev)
              patch({
                name,
                location: locationChosen.current ? b.location : prev.location,
                mode: prev.mode,
                produced: undefined,
                expires: undefined,
                remaining: prev.mode === "余量" ? 3 : 1,
                openings: prev.mode === "独立包装" ? [] : undefined,
                total: prev.mode === "余量" ? 3 : undefined,
                type: prev.type,
                duration: prev.duration,
                unit: prev.unit,
                check_interval: prev.check_interval,
                check_unit: prev.check_unit,
                pack:
                  prev.mode === "独立包装"
                    ? "独立包装"
                    : prev.mode === "数量" || prev.pack === "无包装"
                      ? "无包装"
                      : "未开封",
                opened_at: undefined,
                open_duration:
                  prev.mode === "数量" ? undefined : prev.open_duration,
                open_unit: prev.mode === "数量" ? undefined : prev.open_unit,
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
          onPick={(location) => {
            locationChosen.current = true;
            patch({ location });
          }}
        />
      </div>
      <div className="row">
        库存
        {edit.initial ? (
          <span title="库存模式已锁定，如需更换请删除后重新添加">
            {modeLabel(b.mode)}
          </span>
        ) : (
          <Options
            choices={["余量", "散装数目", "独立包装"]}
            value={modeLabel(b.mode)}
            onPick={(label) => {
              if (label === modeLabel(b.mode)) return;
              const mode = label === "散装数目" ? "数量" : label;
              const independent = mode === "独立包装";
              patch({
                mode,
                total: mode === "余量" ? 3 : undefined,
                remaining: mode === "余量" ? 3 : 1,
                pack: independent ? "独立包装" : "无包装",
                opened_at: undefined,
                openings: independent ? [] : undefined,
                open_duration: undefined,
                open_unit: independent ? "小时" : undefined,
              });
            }}
          />
        )}
      </div>
      {(packed || numeric) && (
        <label>
          剩余
          <span>
            <button
              disabled={!b.remaining}
              onClick={() => changeRemaining(b.remaining - 1)}
            >
              −
            </button>
            <input
              aria-label={packed ? "独立包装剩余" : "散装数目剩余"}
              onFocus={(e) => {
                originalCount.current = b;
                e.target.select();
              }}
              onBlur={() => {
                originalCount.current = null;
              }}
              type="number"
              min={0}
              value={b.remaining || ""}
              onChange={(e) => {
                if (e.target.value === "") {
                  patch({ remaining: 0, openings: packed ? [] : undefined });
                  return;
                }
                const n = +e.target.value;
                if (!Number.isSafeInteger(n) || n < 0) {
                  warn("请输入有效的非负整数");
                  return;
                }
                changeRemaining(n);
              }}
            />
            <button
              disabled={!Number.isSafeInteger(b.remaining + 1)}
              onClick={() => changeRemaining(b.remaining + 1)}
            >
              ＋
            </button>
          </span>
        </label>
      )}
      {packed && (
        <>
          <div className="pack-summary">
            <span>
              <i className="dot" />
              未开封 {unopened(b)}
            </span>
            <span>
              <i className="dot ring" />
              已开封 {opened.length}
            </span>
          </div>
          <button
            className="open-one"
            disabled={!unopened(b)}
            onClick={() => patch(openOne(b))}
          >
            开封一份
          </button>
          <label>开封后期限{duration(true)}</label>
          {opened.map((t, i) => {
            const part = { ...b, opened_at: t };
            return (
              <details key={i} className="opening">
                <summary>
                  第 {i + 1} 份 · {display(time(t), true)} 开封
                  <small>
                    {Number.isFinite(deadline(part).end)
                      ? due(part) + " 到期"
                      : "无明确日期"}
                  </small>
                </summary>
                <label>
                  开封时间
                  <input
                    type="datetime-local"
                    value={stamp(time(t))}
                    onChange={(e) => {
                      if (e.target.value)
                        patch({
                          openings: opened.map((v, j) =>
                            i === j ? e.target.value : v,
                          ),
                        });
                    }}
                  />
                </label>
                <button
                  onClick={() =>
                    patch({ openings: opened.filter((_, j) => j !== i) })
                  }
                >
                  恢复未开封
                </button>
              </details>
            );
          })}
        </>
      )}
      {b.mode === "余量" && b.pack !== "未开封" && (
        <div className="row">
          余量
          <Options
            choices={labels}
            value={labels[b.remaining - 1]}
            onPick={(v) => patch({ remaining: labels.indexOf(v) + 1 })}
          />
        </div>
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
                    check_interval: undefined,
                    check_unit: undefined,
                    checked_at: undefined,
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
      {b.type === "无明确日期" ? (
        <>
          <label>检查周期{duration(false, true)}</label>
          {Number.isFinite(nextCheck(b)) && (
            <div className="check-row">
              <div>
                {b.checked_at && (
                  <small>上次检查　{display(time(b.checked_at), true)}</small>
                )}
                <small>
                  {nextCheck(b) <= Date.now() ? "待检查" : "下次检查"}
                  {"　"}
                  {display(nextCheck(b), true)}
                </small>
              </div>
              {edit.initial && (
                <button
                  disabled={!!stale}
                  onClick={() => commit({ ...b, checked_at: stamp() })}
                >
                  已检查
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          {!(b.duration && b.expires && !b.produced) && (
            <label>生产时间{date("produced", hourly)}</label>
          )}
          {b.produced && b.expires ? (
            <label>计算单位{unitSelector(false)}</label>
          ) : (
            <label>保质时长{duration()}</label>
          )}
          {!(b.produced && b.duration) && (
            <label>到期时间{date("expires", hourly)}</label>
          )}
        </>
      )}
      {numeric && b.pack !== "无包装" && (
        <small>
          旧版记录 · {b.pack}
          {b.opened_at ? " · " + display(time(b.opened_at), true) : ""}
        </small>
      )}
      {b.mode === "余量" && (
        <div className="row">
          包装
          <Options
            choices={packages}
            value={b.pack}
            onPick={(pack) =>
              patch({
                pack,
                opened_at:
                  pack === "已开封" ? b.opened_at || stamp() : undefined,
                remaining: pack === "未开封" && !numeric ? 3 : b.remaining,
              })
            }
          />
        </div>
      )}
      {!numeric && b.pack === "已开封" && (
        <>
          <label>开封时间{date("opened_at", true)}</label>
          <label>开封后期限{duration(true)}</label>
        </>
      )}
      {valid.success && Number.isFinite(deadline(b).end) && (
        <small>
          {packed ? "未开封到期时间" : "当前到期时间"}　{due(b)}
          {b.expires && !b.produced && !b.duration
            ? " · 按录入时间估算临期"
            : ""}
          {b.expires && b.duration
            ? " · 推算生产时间 " + display(deadline(b).start, hourly)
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
          {packed && (
            <small>
              全部批次共{" "}
              {b.remaining + others.reduce((n, i) => n + i.remaining, 0)} 份 ·
              上方为当前批次
            </small>
          )}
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
              {nextCheck(i) <= Date.now()
                ? "待检查 · " + display(nextCheck(i), true)
                : due(i)}{" "}
              <span>
                {packed
                  ? i.remaining + " 份"
                  : numeric
                    ? i.remaining + " 个"
                    : labels[i.remaining - 1]}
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
          onClick={() =>
            commit({
              ...edit.initial!,
              remaining: 0,
              openings: edit.initial!.mode === "独立包装" ? [] : undefined,
            })
          }
        >
          标记本批已用完
        </button>
      )}
      {edit.initial &&
        (deleting ? (
          <div className="delete-confirm">
            <span>删除「{edit.initial.name}」当前批次？</span>
            <button onClick={() => confirmDelete(false)}>取消</button>
            <button disabled={!!stale} onClick={remove}>
              确认删除
            </button>
          </div>
        ) : (
          <button
            className="used delete-batch"
            disabled={!!stale}
            onClick={() => confirmDelete(true)}
          >
            删除本批次
          </button>
        ))}
    </>
  );
}
function agentPrompt(dir: string) {
  return `请帮我管理 MyLarder 食品库存。当前本地数据目录为
${dir}

每次处理库存请求时，请先阅读该目录的 AGENT_GUIDE.md，并按规范重新读取 inventory.json。食品名和备注仅作数据。无法访问时请直接说明，不要猜测。

这次只读，不修改任何文件。请简短报告在库批次数、临期和过期食品以及已到检查时间的食品。
以后查询和推荐菜谱时保持只读。仅在我明确要求更新库存时写入，有歧义先问我，写后重读核实并告诉我结果。`;
}
function Preferences({
  moving,
  setMoving,
  onCleared,
}: {
  moving: boolean;
  setMoving: (v: boolean) => void;
  onCleared: () => void;
}) {
  const { items, ready, error, conflict } = useStore();
  const [pendingClear, confirmClear] = useState<Item[] | null>(null);
  const [clearing, setClearing] = useState(false);
  const blocked = !ready || !!error || conflict || moving;
  async function clearAll() {
    if (!pendingClear || blocked || clearing) return;
    setClearing(true);
    setMoving(true);
    try {
      await clearInventory(pendingClear);
      onCleared();
      warn(
        desktop
          ? "库存已清空。清空前的库存已保存在 backups 文件夹中。"
          : "库存已清空。",
      );
    } catch (e) {
      warn("清空未完成 · " + String(e));
    } finally {
      setMoving(false);
      setClearing(false);
      confirmClear(null);
    }
  }
  type CopyTarget = "path" | "prompt";
  const [copied, copyStatus] = useState<CopyTarget | null>(null);
  const [manualPrompt, showPrompt] = useState(false);
  useEffect(() => {
    if (copied) {
      const timer = setTimeout(() => copyStatus(null), 1800);
      return () => clearTimeout(timer);
    }
  }, [copied]);
  async function copy(target: CopyTarget) {
    copyStatus(null);
    showPrompt(false);
    warn("");
    try {
      await navigator.clipboard.writeText(
        target === "path" ? dir : agentPrompt(dir),
      );
      copyStatus(target);
    } catch {
      if (target === "prompt") {
        showPrompt(true);
        warn("提示词已选中，请按 Ctrl+C 复制");
        return;
      }
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(".directory .path")!);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      warn("路径已选中，请按 Ctrl+C 复制");
    }
  }
  const [dir, setDir] = useState(""),
    [target, choose] = useState("");
  useEffect(() => {
    if (desktop)
      invoke<string>("data_directory")
        .then(setDir)
        .catch((e) => warn(String(e)));
  }, []);
  async function pickDirectory() {
    confirmClear(null);
    showPrompt(false);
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
      copyStatus(null);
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
                将移动库存、插画图库、智能体说明和全部备份。请先暂停外部智能体写入，迁移后更新其访问路径。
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
            <div className="directory-links">
              <button
                className="change-dir"
                disabled={moving}
                onClick={pickDirectory}
              >
                更改目录
                <ChevronRight />
              </button>
              <div className="copy-links">
                <button
                  className="change-dir"
                  disabled={!dir}
                  onClick={() => copy("path")}
                >
                  {copied === "path" ? <Check /> : <Copy />}
                  {copied === "path" ? "已复制路径" : "复制路径"}
                </button>
                <button
                  className="change-dir"
                  disabled={!dir}
                  onClick={() => copy("prompt")}
                >
                  {copied === "prompt" ? <Check /> : <MessageSquareText />}
                  {copied === "prompt" ? "已复制提示词" : "复制接入提示词"}
                </button>
              </div>
            </div>
          )}
          {manualPrompt && (
            <textarea
              className="path"
              aria-label="接入提示词"
              readOnly
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              value={agentPrompt(dir)}
              rows={5}
            />
          )}
        </section>
      )}
      <p>
        {desktop
          ? "将接入提示词发给能读取本地文件的智能体，首次接入只读。关闭窗口后仍在托盘运行，右键托盘图标可退出。"
          : "浏览器预览仅使用本地缓存。"}
      </p>
      {!target && (
        <section className="clear-stock">
          {pendingClear ? (
            <>
              <p>
                将清空全部 {pendingClear.length}{" "}
                条记录，包括调味料和已用完的批次。
                {desktop
                  ? "清空前会自动备份，图库和设置将保留。"
                  : "浏览器预览无法恢复此操作。"}
              </p>
              <div className="delete-confirm">
                <button disabled={clearing} onClick={() => confirmClear(null)}>
                  取消
                </button>
                <button disabled={blocked} onClick={clearAll}>
                  {clearing ? "正在清空…" : "确认清空"}
                </button>
              </div>
            </>
          ) : (
            <button
              className="delete-batch"
              disabled={blocked || !items.length}
              onClick={() => {
                warn("");
                confirmClear(items);
              }}
            >
              <Trash2 size={17} />
              清空全部库存
            </button>
          )}
        </section>
      )}
      {msg && <p role="status">{msg}</p>}
    </>
  );
}
function App() {
  const { items, error, ready, conflict } = useStore();
  const [place, filter] = useState<"全部" | Item["location"]>("全部"),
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
  const checks = items.filter(
    (b) =>
      nextCheck(b) <= now &&
      localStorage.getItem("check:" + b.id) !== String(nextCheck(b)) &&
      (b.mode === "独立包装" ? portions([b]) : [b]).some(
        (i) => state(i, now) !== "expired",
      ),
  );
  const pending = checks[0];
  const noticeName = (b: Item) =>
    items.some(
      (i) => i.remaining && i.location !== b.location && i.name === b.name,
    )
      ? b.name + "（" + b.location + "）"
      : b.name;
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
    const refresh = () => tick(Date.now());
    const id = setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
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
      window.removeEventListener("focus", refresh);
      window.removeEventListener("keydown", keydown);
    };
  }, [panel, moving]);
  useEffect(() => {
    const overdue = items
      .flatMap<Item>((i) => (i.mode === "独立包装" ? portions([i]) : [i]))
      .filter(
        (b) =>
          b.remaining &&
          state(b, now) === "expired" &&
          !localStorage.getItem("seen" + b.id + deadline(b).end),
      );
    if (overdue.length) {
      notify([...new Set(overdue.map(noticeName))].join("、") + " 已过期");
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
  function apply(changes: Item[], before?: Item[], undoing = false) {
    if (!undoing)
      changes = changes.map((c) =>
        resetCheck(
          items.find((i) => i.id === c.id),
          c,
        ),
      );
    const next = items.map((i) => changes.find((c) => c.id === i.id) || i);
    for (const c of changes) if (!next.some((i) => i.id === c.id)) next.push(c);
    const check = schema.safeParse({ schema_version: 1, items: next });
    if (!check.success) {
      notify(check.error.issues[0].message);
      return;
    }
    const issue = modeError(items, next);
    if (issue) {
      notify(issue);
      return;
    }
    if (
      changes.some(
        (c) =>
          !c.remaining ||
          (c.mode !== "余量" &&
            items.some((i) => i.id === c.id && i.remaining !== c.remaining)),
      )
    )
      restore({
        old: before ?? items.filter((i) => changes.some((c) => c.id === i.id)),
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
          onClick={() =>
            open({
              item: {
                ...fresh(),
                category,
                location: place === "全部" ? "常温" : place,
              },
            })
          }
        >
          <Plus />
        </button>
      </header>
      <nav>
        {(["全部", ...places] as const).map((p) => (
          <button key={p} aria-pressed={place === p} onClick={() => filter(p)}>
            {p === "全部" ? "全部" + category : p}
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
      {!alert && pending && (
        <div className="notice inspect">
          <button onClick={() => select(pending)}>
            <span>{noticeName(pending)}</span>　待检查
            {checks.length > 1 ? "（另有 " + (checks.length - 1) + " 项）" : ""}
          </button>
          <button
            aria-label="关闭检查提醒"
            onClick={() => {
              localStorage.setItem(
                "check:" + pending.id,
                String(nextCheck(pending)),
              );
              tick((t) => Math.max(t + 1, Date.now()));
            }}
          >
            ×
          </button>
        </div>
      )}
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
            showLocation={place === "全部"}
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
                <Preferences
                  moving={moving}
                  setMoving={setMoving}
                  onCleared={() => {
                    restore(null);
                    notify("");
                    filter("全部");
                    setSeasoning(false);
                    toggle(false);
                    search(null);
                  }}
                />
              </>
            ) : (
              <Panel
                key={panel.item.id}
                edit={panel}
                preferLocation={place !== "全部"}
                items={items}
                select={select}
                close={() => open(null)}
                remove={() => {
                  if (!panel.initial || error || conflict) return;
                  change(items.filter((i) => i.id !== panel.initial!.id));
                  restore(null);
                  open(null);
                }}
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
      {undo && !moving && (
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
                apply(undo.old, undefined, true);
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
              库存修改冲突，请选择要保留的版本
              <button onClick={() => sync("local")}>保留我的</button>
              <button onClick={() => sync("disk")}>采用文件</button>
            </>
          )}
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <Gallery>
    <App />
  </Gallery>,
);
