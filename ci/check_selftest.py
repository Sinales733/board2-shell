"""云端模拟器跑完以后检查自检结果，有一条不对就让 CI 变红（exit 1）。用法：python3 ci/check_selftest.py <输出目录> [部分]
部分（和 ci/sim_shots.sh 一样）：main = 截图、自检 + testGhost + testPalm（1.11）；ink = 全屏 testInk + testSnap + testSnapRect；inkw = 窗口模式 testInk；all（默认）= 全部。
每一部分查的东西和 1.8 整套时一条不少，只是按部分分开查。"""
import json
import os
import re
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:  # noqa: BLE001
    pass

out = sys.argv[1]
part = sys.argv[2] if len(sys.argv) > 2 else "all"
if part not in ("all", "main", "ink", "inkw"):
    # 不认识的部分：一样都不查就会"全过"，所以直接报错
    print(f"✗ check_selftest: 不认识的部分参数 {part!r}（只能是 all / main / ink / inkw）")
    sys.exit(2)
has =lambda p: part in ("all", p)
bad = []


def load(name):
    try:
        return json.load(open(os.path.join(out, name), encoding="utf-8"))
    except Exception as e:  # noqa: BLE001
        bad.append(f"{name}: 读不到（{e}）")
        return {}


def check(cond, msg):
    if not cond:
        bad.append(msg)


# 每一张都要等到 App 说"可以拍了"
for log in (["xctest.log", "xctest-motion.log"] if has("main") else []) + (["xctest-motion-warm.log"] if part == "ink" else []):
    p = os.path.join(out, log)
    if os.path.exists(p):
        for line in open(p, encoding="utf-8", errors="replace"):
            m = re.match(r"^SHOT (\S+) ready=(\w+)", line)
            if m and m.group(2) != "true":
                bad.append(f"{m.group(1)} 没等到就绪")
    else:
        bad.append(f"{log} 不在")

def check_main():
  on = load("selftest-online.json")
  check(on.get("ready") is True, "在线：页面没就绪")
  check(on.get("steps", 0) > 0 and on.get("reached") == on.get("steps", 0) - 1, f"在线：没走到最后一步 {on.get('reached')}/{on.get('steps')}")
  check(on.get("svgNodes", 0) > 0, "在线：画面是空的")
  check(on.get("postRoundTrip") is True, "在线：POST /draft 往返失败")
  check(len(on.get("sse") or []) == 2, f"在线：问答流式没收全 {on.get('sse')}")
  check(on.get("reqPost") == 200 and on.get("reqRoundTrip") is True, "在线：用 Request 对象发 POST 不对（第 26 条）")
  check(on.get("abort") == "AbortError", f"在线：AbortController 没生效 {on.get('abort')}（第 26 条）")
  check(on.get("evilStatus") == 400, f"在线：消息桥接受了别的主机 {on.get('evilStatus')}（第 19 条）")
  check(on.get("badPathRejected") is True, "在线：站外路径没拒绝（第 19 条）")
  check(on.get("stillB2") is True and on.get("externalOpened") is True, "在线：站外链接把主页面换掉了（第 6 条）")
  check(on.get("oldVersionEvicted") is True, "在线：同一路径的旧 v= 没删（第 18 条）")
  check(on.get("clearPersisted") is True, "在线：清空没存盘（第 1 条）")
  check(on.get("undoPersisted") is True, "在线：撤销没存盘（第 1 条）")
  check(on.get("serverMatchesLocal") is True, f"在线：电脑上留的不是最新那份 {on.get('serverT')} vs {on.get('localT')}（第 3、23 条）")
  check(on.get("tIsInteger") is True, "在线：时间不是整数毫秒（第 24 条）")
  check(on.get("idleTimerDisabled") is True, "在线：屏幕常亮没打开（第 13 条）")
  check(on.get("mergeRoundTrip") is True, f"在线：存盘读回再合并，笔画变多了（creationDate 全精度相等={on.get('creationDateExactAfterRoundTrip')}）")
  check(on.get("legacySource") == "fixture", f"在线：旧笔迹样本不是示例页里那份（{on.get('legacySource')}）")
  check(on.get("legacyReadSame") is True, f"在线：旧笔迹样本读出来不一样（来源 {on.get('legacySource')}，读到 {on.get('legacyStrokes')} 笔）")
  # 1.11 防手掌（InkLayer.palmSelfTest，纯函数）：网页 palm 字段解析、③ 首点跳变判据的边界、修头保留墨水 / 变换 / 蒙版 / 创建时间
  check(on.get("palmCfgParse") is True, f"在线：palm 字段解析不对（没有字段 / null / 类型不对都该全开，0 / false 才关；age 没有 / 不是数 = 250，夹在 50–2000）{on.get('palmAgeCases')}")
  check(on.get("jumpCheckCases") is True, f"在线：首点跳变判据不对 {on.get('jumpCheckGot')}")
  check(on.get("inkEndCases") is True, f"在线：③ 认刚写的那一笔的规则不对 {on.get('inkEndGot')}")
  check(on.get("jumpTrimKeeps") is True, "在线：修头后的笔画没保住原来的属性，或者剩不到 2 个点 / drop=0 时没拒绝")

  off = load("selftest-offline.json")
  check(off.get("ready") is True, "离线：页面没就绪")
  check(off.get("steps", 0) > 0 and off.get("reached") == off.get("steps", 0) - 1, f"离线：没走到最后一步 {off.get('reached')}/{off.get('steps')}")
  check(off.get("answerQueued") is True, "离线：答题记录没排队")

  before = load("stub-posts.json")
  after = load("stub-posts-after-replay.json")
  n0 = sum(1 for x in before if isinstance(x, dict) and x.get("path") == "/answer")
  n1 = sum(1 for x in after if isinstance(x, dict) and x.get("path") == "/answer")
  check(n1 > n0, f"重新连上后排队的记录没补发（/answer {n0} → {n1}）")

  for t in ("night", "day"):
      for o in ("landscape", "portrait"):
          v = load(f"noconn-{o}-{t}.value.json") if os.path.exists(os.path.join(out, f"noconn-{o}-{t}.value.json")) else {}
          check(v.get("reason") == "refused", f"连不上页 {o}-{t}：原因 {v.get('reason')}，应为 refused（第 7 条）")

  for t in ("night", "day"):
      for o in ("landscape", "portrait"):
          v = load(f"drawer-{o}-{t}.value.json")
          check(v.get("ready") is True and v.get("icons", 0) >= 3, f"抽屉 {o}-{t}：没摆好 {v}")
          check(not v.get("overlap"), f"抽屉 {o}-{t}：图标和字压在一起 {v.get('overlap')}")
          check(v.get("cut") == 0, f"抽屉 {o}-{t}：数字被截断 {v.get('cut')}")
          check(v.get("smallIcons") == 0, f"抽屉 {o}-{t}：图标点击区小于 42")
          check("1234" in (v.get("sum") or "") and "888" in (v.get("sum") or ""), f"抽屉 {o}-{t}：没用大数字测 {v.get('sum')}")



if has("main"):
    check_main()

names = [n.strip() for n in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "ink_steps.txt"), encoding="utf-8") if n.strip()]
check(len(names) == len(set(names)), f"步骤名单里有重名：{sorted({n for n in names if names.count(n) > 1})}")


def stepmap(doc, label):
    """步骤名 → 步骤；同一个名字出现两次就报错（后一个会把前一个盖掉，失败会被藏起来）"""
    out, dup = {}, []
    for st in (doc.get("steps") or []):
        n = st.get("name")
        if n in out:
            dup.append(n)
        out[n] = st
    check(not dup, f"{label}：步骤重名 {sorted(set(dup))}")
    return out


def cancel_check(doc, label):
    """被取消的触摸：直接看计数，不靠那一步自己的 ok；主线程卡顿：打印次数、最长"""
    for o in ("portrait", "landscape"):
        cs = (doc.get("cancels") or {}).get(o)
        check(isinstance(cs, dict), f"{label} 被取消的触摸 {o}：没有统计")
        if isinstance(cs, dict):
            n = (cs.get("nativeTouchCancelled") or 0) + (cs.get("webPointerCancel") or 0) + (cs.get("webTouchCancel") or 0)
            setup = cs.get("setupResizeDrag") or []
            print(f"{label} 被取消的触摸 {o}：原生 {cs.get('nativeTouchCancelled')}、网页 pointercancel {cs.get('webPointerCancel')}、touchcancel {cs.get('webTouchCancel')}"
                  + (f"（另有测试自己造的取消 {len(setup)} 条——拖窗口缩放把手、按住时打开别的 App——不计入）" if setup else ""))
            check(n == 0, f"{label} {o}：有被取消的触摸 {n} 次：{(cs.get('lines') or [])[:4]}")
        ms = (doc.get("mainThread") or {}).get(o)
        if isinstance(ms, dict):
            print(f"{label} 主线程 ≥250ms 卡顿 {o}：{ms.get('count')} 次，最长 {ms.get('maxMs')} ms，≥1 秒 {ms.get('over1s')} 次")


if has("ink"):
    ink = load("inktest.json")
    steps = stepmap(ink, "全屏")
    for o in ("portrait", "landscape"):
        for n in names:
            if o == "landscape" and n.startswith("eraser: pixels"):   # 逐像素比画面只在竖屏做
                continue
            st = steps.get(f"{o}: {n}")
            if st is None:
                bad.append(f"真实触摸写字 {o}: 少了一步「{n}」")
            elif st.get("ok") is not True:
                if o == "portrait" and n == "app runs full screen" and st.get("env") is True \
                        and (steps.get("landscape: app runs full screen") or {}).get("ok") is True:
                    print(f"（环境限制，不计入）竖屏全屏：{st.get('note')}")
                    continue
                bad.append(f"真实触摸写字 {o}: {n}：{st.get('note')}")
    cancel_check(ink, "全屏")
    extra = [k for k in steps if k.split(": ", 1)[-1] not in names]
    check(not extra, f"真实触摸写字：名单外的步骤 {extra}")

# 窗口模式那一遍（iPadOS 26 用户可以把 App 开成窗口）：整套同样必须全过，坐标按窗口框换算
if has("inkw"):
    inkw = load("inktest-windowed.json")
    stw = stepmap(inkw, "窗口模式")
    WN = "app runs in a window (windowed pass)"
    for o in ("portrait", "landscape"):
        for n in names:
            if o == "landscape" and n.startswith("eraser: pixels"):
                continue
            n2 = WN if n == "app runs full screen" else n
            st = stw.get(f"{o}: {n2}")
            if st is None:
                bad.append(f"窗口模式 {o}: 少了一步「{n2}」")
            elif st.get("ok") is not True:
                if o == "landscape" and n2 == WN and st.get("env") is True:
                    print(f"（记录）窗口模式横屏：{st.get('note')}")
                    continue
                bad.append(f"窗口模式 {o}: {n2}：{st.get('note')}")
    cancel_check(inkw, "窗口模式")
    extraw = [k for k in stw if k.split(": ", 1)[-1] not in names + [WN]]
    check(not extraw, f"窗口模式：名单外的步骤 {extraw}")

# 带上草稿纸（1.9，testSnap，ink 部分）：名单上每一步都要有、都要过
SNAP_STEPS = ["button shown in this App (B2Native.snap)", "open ask panel (one tap on bubble)",
              "empty draft: one tap shows the empty hint, no thumbnail",
              "old v2 strokes only: reopen ask panel (one tap on bubble)", "old v2 strokes only: one tap attaches them as an image (App had none)",
              "old v2 image is not blank and sensible", "remove that thumbnail (one tap on its x)",
              "open draft with ask panel open (one tap)",
              "write stroke 1", "write stroke 2", "write stroke 3", "draft open: one tap adds an uploaded thumbnail",
              "exported image is not blank", "exported image size is sensible", "uploaded bytes equal exported bytes",
              "export leaves strokes and view untouched", "close draft (one tap)",
              "draft closed: one tap adds a second thumbnail from the saved drawing"]
if has("ink"):
    sn = load("snaptest.json")
    sst = stepmap(sn, "带上草稿纸")
    for n in SNAP_STEPS:
        st = sst.get(n)
        if st is None:
            bad.append(f"带上草稿纸：少了一步「{n}」")
        elif st.get("ok") is not True:
            bad.append(f"带上草稿纸：{n}：{st.get('note')}")
    extras = [k for k in sst if k not in SNAP_STEPS]
    check(not extras, f"带上草稿纸：名单外的步骤 {extras}")

# 按纸面范围导出（1.10，testSnapRect，ink 部分）、换纸残影（1.10，testGhost，main 部分）：和 testSnap 一样，名单上每一步都要有、都要过，名单外的步骤也算错
SNAPRECT_STEPS = ["flags snapRect and ghostFix set by the App", "open draft (one tap)", "write stroke A", "write stroke B",
                  "rect around stroke A, scale 2: ok, box = rect, size = rect x 2, bounds = page, part false",
                  "rect A image: ink where stroke A is (endpoints inside the ink box, ink inside its outline)",
                  "same stroke through another rect and scale lands on the same paper spot",
                  "rect around stroke B, no scale: 1.9 scale rule, box = rect",
                  "rect over blank paper: why empty, box null, bounds = page",
                  "no rect: same as 1.9 (strokes + 40, max 2000, up to 3x), plus box / bounds / part false",
                  "page receives the new fields (box, bounds, part, scale) with the old ones",
                  "bad rects and missing id: why error, err rect / id, no image",
                  "rect snaps leave strokes and view untouched", "write far stroke C (5000 to the right)",
                  "no rect, strokes wider than 3000: part true, box inside the visible window",
                  "rect over all strokes, scale 3: capped at max 2500, box = rect, part false, both ends inked",
                  "close draft (one tap)", "closed draft: rect snap reads the saved drawing, same image as when open"]
GHOST_STEPS = ["open 2009-01 (one tap): blank paper, canvas not renewed",
               "switch to 2009-02 by real taps: blank paper, canvas not renewed (it never showed ink)",
               "switch back to blank 2009-01: canvas not renewed", "write 4 strokes on 2009-01",
               "pixel check sees the strokes (zone differs from blank 2009-01)",
               "close, switch to 2009-02 by real taps, open: id 2009-02, 0 strokes",
               "canvas renewed before it was shown (ghost guard logged), no edit menu on it",
               "no ghost: zone where 2009-01's strokes were matches blank 2009-02",
               "switch back to 2009-01: not renewed (new canvas only showed blank paper), same strokes point by point, view follows canvas",
               "renewed canvas: write a stroke", "renewed canvas: toolbar eraser then pen", "renewed canvas: toolbar undo removes that stroke",
               "close and reopen same paper: renewed, strokes kept, no edit menu", "ink log: renewed exactly 2 times, no 'ghost suspect' line"]


def list_check(fname, label, want):
    sm = stepmap(load(fname), label)
    for n in want:
        st = sm.get(n)
        if st is None:
            bad.append(f"{label}：少了一步「{n}」")
        elif st.get("ok") is not True:
            bad.append(f"{label}：{n}：{st.get('note')}")
    extras = [k for k in sm if k not in want]
    check(not extras, f"{label}：名单外的步骤 {extras}")


if has("ink"):
    list_check("snaprecttest.json", "按范围导出", SNAPRECT_STEPS)
if has("main"):
    list_check("ghosttest.json", "换纸残影", GHOST_STEPS)

# 防手掌（1.11，testPalm，main 部分，横屏一遍）
PALM_STEPS = ["open draft (one tap): back, fling, trim all on (page palm field absent or all on), logged",
              "fling off: a fast flick coasts on (simulator makes inertia)",
              "fling on: a flick that would coast 30pt+ stops where the finger lifts",
              "system takes a finger that dragged the paper (another app opened): paper back where it was, old draft follows",
              "before jump trim: write a normal stroke",
              "jump trim (right after an undoable real stroke): first point 200pt off is removed, stroke kept, undo stack cleared",
              "before jump drop: write a normal stroke",
              "jump drop (right after an undoable real stroke): 2-point stroke that only jumps is deleted, undo stack cleared",
              "after a fix: write a normal stroke", "after a fix: toolbar undo removes that normal stroke",
              "trim off: the same synthetic stroke is left as it is",
              "ink log: exactly 2 jump trim / jump drop lines (the two synthetic strokes)",
              "record only: a fast real stroke (3000 pt/s)"]
if has("main"):
    list_check("palmtest.json", "防手掌", PALM_STEPS)


def lines_in(fnames, keys):
    """这些 ink 日志里含 keys 之一的行"""
    hits = []
    for fn in fnames:
        p = os.path.join(out, fn)
        if not os.path.exists(p):
            continue
        for line in open(p, encoding="utf-8", errors="replace"):
            if any(k in line for k in keys):
                hits.append(f"{fn}: {line.strip()[:160]}")
    return hits


def ink_logs(prefixes):
    try:
        names_ = sorted(os.listdir(out))
    except Exception:  # noqa: BLE001
        return []
    return [n for n in names_ if n.endswith(".ink.log") and any(n.startswith(p) for p in prefixes)]


# 不许误伤（别的真实触摸测试都是 0.3 秒按住再 250 点 / 秒慢拖、挪纸的手指正常抬起）：
# ③ 除了 testPalm 自己造的两笔，别的日志里一行 jump trim / jump drop 都不许有；① 别的日志里一行 palm back: 都不许有（testInk 主动造取消那一下按在工具条上，纸没动）
JUMP_SCAN = (["inktest-", "snaptest", "snaprect"] if has("ink") else []) + (["inktestw-"] if has("inkw") else []) + (["ghosttest"] if has("main") else [])
if JUMP_SCAN:
    scanned = ink_logs(JUMP_SCAN)
    check(len(scanned) > 0, f"误伤检查一个 ink 日志都没找到（找的前缀 {JUMP_SCAN}）：等于没查")
    jl = lines_in(scanned, ("jump trim:", "jump drop:"))
    pb = lines_in(scanned, ("palm back:",))
    print(f"误伤检查：看了 {len(scanned)} 个 ink 日志 {scanned}，jump trim / jump drop {len(jl)} 行，palm back {len(pb)} 行")
    check(not jl, f"③ 在别的测试里动了笔画：{jl[:4]}")
    check(not pb, f"① 在别的测试里把纸放回了：{pb[:4]}")

print("===== 自检结果 =====")
if bad:
    for b in bad:
        print("✗", b)
    sys.exit(1)
print("全部通过")
