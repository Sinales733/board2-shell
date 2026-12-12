/* kit/draft.js：全局草稿纸。任何界面右上角都有一个小按钮（问答气泡的左边），点一下整页盖一层纸，再点收起。
   2026-11-22 改成无限画布：纸没有边、没有“页”。笔迹存在“纸面坐标”里，屏幕只是一个能平移、能缩放的取景窗（V：屏幕 = 纸面 × z + (x, y)）。
   笔和手分工：Apple Pencil（pointerType pen）落笔就画；单根手指不画、穿透到下面照常点按、翻步、滑动（纸和画布都是 pointer-events:none，
     在 window 的捕获阶段把要画的那支笔的 pointer 事件拦下来自己画，不让它传给下面）。没带笔时工具条“更多”里打开“手指也能画”（默认关）：打开后单指画。
   双指 = 移动、缩放取景窗（只在草稿纸开着时）：两指中点下面那个纸面上的点一直跟着两指中点走，两指张开合拢按距离比例缩放（5% 到 3000%），可同时进行。
     第二根手指落下的那一刻，第一根手指在下面已经开始的手势（翻步的拖动、长按“问这里”、进度条）发一个 pointercancel 作废，之后两根手指的事件都吞掉；
     手指（任何一根）落在纸上面的那几层（问答面板、选题抽屉、原卷 / 书页、薄弱点、出处书页、“问这里”、工具条）上的不算，照常给那些层。
     手势中途抬起一根，剩下的一根接着拖；全抬起才结束。“手指也能画”打开时，第一根手指已经在画的那一笔作废，改成双指手势。
     Safari 的页面级双指缩放、回弹：草稿纸开着时双指的 touchmove 和 gesturestart / gesturechange / gestureend 都 preventDefault。
   防手掌：笔正在画、或刚抬起 0.35 秒内落下的手指一律当掌根：pointer 事件吞掉，也不算进双指手势（到它抬起为止）；手势进行中笔落下，手势就地停住。
   画质：缩放后按矢量重画（每笔存的是点，不是位图），线宽跟着缩放等比变（纸面上粗细不变）；新写的一笔按“屏幕上看着一样粗”记：
     每笔记下写它时的比例 k = 1 / z、起点 o（纸面坐标），点是相对起点的屏幕像素（取 0.5），纸面坐标 = o + 点 × k，粗细（w，屏幕像素）在纸面上也乘 k。橡皮同理。
   快：每笔的包围盒算一次记着，只画和取景窗相交的；缩得很小时相邻点不到一个像素的跳过；粗细相近的连续几段合成一条路径一次画。
     双指移动时先把画布当成一张图做 CSS 变换（几乎不花时间），手停下来（0.12 秒不动）或抬手后再按矢量重画；如果上一次整张重画不到 8 毫秒，移动中每帧直接矢量重画。
   纸：透明度滑条（工具条中间那根竖条）拉到顶是不透明的纸，往下拉纸变淡、能看见下面的讲解；记住上次的值。纸本身不算“浮层”，开着照常翻步。
     纸淡着在讲解上勾画时，移动或缩放过取景窗，笔迹自然和下面的讲解对不上；回到 100% 且在原点（x = y = 0）时和以前一样一一对齐。
   工具：笔 / 橡皮（擦成透明，也是一笔，能撤销）/ 颜色（墨、红、蓝、绿四种，存的是名字，昼夜两套各有各的色值）/ 撤销 / 透明度 /
     缩放比例（显示“100%”这样的数；点它回到 100%，并回到有笔迹的地方：原点那一屏有笔迹就回原点，否则全部笔迹装得下就居中显示全部，装不下就去最后写的那一笔；一笔都没有回原点）/
     更多（清空整张草稿要点两次、手指也能画）/ 收起。
   Apple Pencil 双击：网页拿不到，原生套壳收到双击时派发 window 上的 b2-pencil-doubletap（或调 window.B2PencilDoubleTap()）。
     草稿纸开着：笔 ⇄ 橡皮来回切（颜色是单独记的，切回笔还是上次的颜色），切到的那个按钮闪一下；草稿纸收着：打开并切到笔。
   工具条按住把手拖到哪都行，松手贴到最近的左边或右边；横屏问答面板开着时贴右边的自动让到面板左边，竖屏不压到面板上。
   存：每道题一份（不在题内、补练里用一份公共的 _common），存矢量笔迹和这道题的取景窗。停笔 1.2 秒自动存、换题前存、收起时存、离开页面前存；只挪了取景窗 4 秒后存。
     存到电脑：GET /draft?id= 、POST /draft（server.py，写 data/draft/<题号>.json）；接口 404（服务没重启）或没连上时存在本机 localStorage（b2draft:<题号>），
     下次打开两边取新的那份；电脑上存成功就删掉本机那份。
   格式（v: 2）：{v: 2, t, view: {cx, cy, z} | null, s: [笔…], pages: []}
     笔 {c: 颜色名, w: 屏幕粗细, e: 是不是橡皮 0/1, k: 写时的 1/z, o: [纸面 x, 纸面 y], p: [x, y, 压感, …]（相对 o 的屏幕像素）}。
     view 是屏幕中心对着的纸面点和缩放；null = 原点（屏幕左上角 = 纸面 (0, 0)、100%）。pages: [] 只是为了 server.py 的格式检查（它要求有 pages 数组），不放东西。
   旧格式（v: 1，{cur, pages: [{w, h, s: [{c, w, e, p}]}]}，点是那页出生时的 CSS 像素）读到就迁移：每一页按顺序从上往下排，页间留 160 的空，
     第 i 页的笔 o = [0, 前面各页高度 + 空的总和]、k = 1、点原样；第 1 页正好在原点，所以 100% 在原点时和以前的位置一模一样。
     旧的 cur 不是第 1 页时，取景窗放在那一页的左上角。迁移完记成待存，下次存就是新格式。本机暂存的那份同样走这一套。
   转屏：不再整页缩放；屏幕中心对着纸面上的同一个点，缩放不变。
   原生笔迹（2026-11-23，iPad 套壳 App 1.3 起）：App 在页面最开头设 window.B2Native.ink = true，并提供 webkit.messageHandlers.b2ink。
     这时新写的字由 App 用 PencilKit 画、存（iPad 上一份，电脑上另存 data/draft/pk_<题号>.json，不碰 <题号>.json）；
     这里照旧管纸、透明度、工具条、双指平移缩放、每题一份，旧的 v2 笔迹只读、照原样画在新字下面，<题号>.json 不再写。
     笔落在纸上：照样吞掉（不让下面的讲解收到），但不画；工具、颜色、手指也能画、昼夜、开关、题号、取景窗、纸上面那几层的位置都发给 App；
     撤销、清空只管新字（发给 App）；“回到有笔迹的地方”把新字的范围也算上。不在 App 里（Safari、电脑浏览器）一切照旧。
     v7（2026-11-23，配 App 1.6）：换题立刻告诉 App（题号一变就换，不等轮询）；App 交回的每题取景窗不被 load 冲掉；取景窗限在纸面 ±48000 内。
     v8（2026-11-23，配 App 1.7）：手指书写时抬手没把手指从 F 里删掉，下一笔落下被当成“第二根手指”，App 那边正在写的一笔被作废——改掉；
     只有真有手指在 App 那边写着时才发 cancel；App 在写的手指 / 笔，touchmove 一律不让下面滚动，手指书写时落在纸上的手指 touchstart 也拦下（页面不滚、不点到下面）；
     笔或手指落下告诉 App 一声（down，App 据此发现“网页看到落笔、App 没收到”）；App 退回网页自己画时调 native.off()。
     v9（2026-11-23，配 App 1.8）：App 改成正规用 PencilKit——草稿纸打开时 App 的画布盖在最上面自己接触摸（笔写字、手指挪纸、双指缩放），
     工具用苹果自带的工具盘，开关用 App 自己的按钮。这里在 App 里只剩：纸（透明度沿用上次的值）、旧 v2 笔迹只读垫底、每题一份、开关状态和题号告诉 App。
     不拦、不吞、不 preventDefault 任何触摸，不发 cancel / down / view / undo / clear；取景窗由 App 定（native.at），这里跟着画旧稿；
     工具条 #dtool 不显示，草稿纸按钮只占位（App 的按钮盖在同一个地方）。浏览器（Safari）里一切照旧。
     v10（2026-11-24，配 App 1.8）：App 里也用这条工具条（不用苹果的工具盘）：笔 / 橡皮 / 颜色 / 手指书写跟着状态消息发给 App，
     撤销、清空、缩放比例发给 App 做；App 回报能不能撤销（native.update）。工具条和展开的小弹层所在的地方 App 的画布让出来给这里。
     清空从“更多”挪到工具条第一层（Safari 里也一样），两次确认照旧：第一次点变成确认态（红框 + 旁边一句 ui.draft.clearSure），4 秒内再点才清。
     App 里清空 = App 的新笔迹 + 这里垫底的旧 v2 笔迹一起清（旧的写回电脑），App 的撤销能把两样都恢复（本次打开期间）。
     每点一下工具条告诉 App 一声（tap，带这边的时间），App 记诊断日志。
     v11（2026-11-24，配 App 1.8，复审后）：抬起时手指已滑出按钮不算；工具条外一有新的按下就不再拦 click，只拦按下点附近、600 毫秒内的；
     小弹层开合、拖手柄松手、转屏立刻报位置；清空确认气泡吞掉触摸；清空和 App 的撤销一一对应（每次清空记一份，换题、收起清掉）；
     旧稿写回电脑失败先存本机、连上再补传，两次写按先后排队；进入确认态 300 毫秒内的第二下不算；换题取消确认态；
     放不下时工具条先收紧、再折成两列；缩放比例按钮回到 100% 并回到有笔迹的地方（App 里把新笔迹的范围也算上）；键盘弹出时位置按可见区域换算；键盘、读屏点的 click（detail=0）不被吃掉。
     v12（2026-11-24，配 App 1.8，第二次复审后；触摸被系统收走时工具条上的按下作废）：旧稿晚到时不覆盖加载期间用户做的事（挪过纸不重置取景、清空过就连回来的一起清、写的字接在后面）；
     加载期间 App 摆过取景窗就不再按旧稿重摆；离线清空的旧稿在 App 告诉"连上了 / 回到前台"时自动补传（先对时间，电脑那份更新就不传）；
     本机存不下时留在内存里补传；问答面板放大后放不下工具条时整个收起（不再折成多列）；报给 App 的工具条位置用算出来的目标位置（不等过渡结束）；
     问答面板、抽屉、提示条一出现 / 消失立刻报；旧版 App（B2Native.v < 4）不藏网页的草稿纸按钮；键盘弹着时旧稿按可见区域错开。
     工具条按钮在手指 / 笔抬起（pointerup）时就生效，不等浏览器合成的 click：模拟器里实测，刚在 App 的画布上写完字，
     第一下点工具条的 click 要晚将近 2 秒才到（App 1.8 测试日志），1.7 真机上工具条“点了好久才动”也是这个样子。
     v13（2026-12-06，配 App 1.9）：导出成一张图（问答面板的“带上草稿纸”，kit/ask.js 调 Kit.draft.snap()，回 {ok, data: JPEG 的 data URL, w, h} 或 {ok: false, why: 'empty' | 'error'}）。
     取哪块：全部笔迹的包围盒四周各留 40；包围盒最长边超过 3000（纸面单位）时，改取取景窗（草稿纸开着是现在看到的那块，收着是这道题存的取景窗）里看得见的那几笔的包围盒（四周留 40、不超出取景窗），
     取景窗里一笔都没有就取最后一笔四周。白底、深色墨（白天那套颜色），最长边 ≤ 2000 像素、最多放大 3 倍，JPEG 0.85。
     App 里（B2Native.snap）：发 {k: 'snap', id, req, max: 2000} 给 App，App 用 PencilKit 按同样的规矩画好交回 Kit.draft.native.snap({req, ok, data, w, h, why})；旧 v2 笔迹不合进去。
     不在 App 里：用离屏 canvas 把 v2 矢量笔迹画出来（橡皮照样擦）。旧版 App（有 B2Native.ink、没有 snap）不能导出，Kit.draft.canSnap() 为假，问答面板不出按钮。
     导出只读：不改笔迹、不改取景窗、不存盘。
     v14（2026-12-06，审查后小修）：App 的回复原样带回 id，req 和 id 都对上才认（页面重载后 req 重新数，晚到的旧回复不会把上一题的图配到这一题）；
     req 从一个随机数起数，重载前后撞号的机会也很小。App 回 empty、但这道题有旧的 v2 网页笔迹（屏幕上垫底看得见的那些）时，改用离屏 canvas 把 v2 笔迹画出来交回；
     App 有原生笔迹时仍然只出原生的，不合成。
   v15（2026-12-07，考试模式 kit/exam.js）：Board2.draftKey 有值时草稿纸按它存取（做题屏每题一份 x<作答时间戳>-<题号>，每次作答一套新纸），没值照旧（题号；补练里 _common）；
     App 里 hookId 也盯 draftKey，一变就换纸；snap(key, {max}) 两个参数都可省（不传和以前一样：当前这份、最长边 2000），给了 key 就导那一份（不用打开）；
     hasInk(key)：这份纸现在有没有笔迹（App 里看 native.update 报的 bounds，浏览器里看 v2 笔迹）；key 不是当前载入的那份返回 null（不知道）。
   v16（2026-12-07，考试模式阶段 B 的圈选，kit/exam.js v2）：ABOVE 加上圈选浮层 #exMark、交卷整理遮罩 #exSnap（纸收着时盖住了 App 的草稿纸按钮也藏）；
     snapBox(key)：snap(key) 现在会取纸面上哪一块 [x0, y0, x1, y1]（纸面坐标；规矩同 v13，四周留 40）。只在这份纸就是当前载入的那份、
     取的是"全部笔迹包围盒"那一档（最长边 ≤ 3000）时知道，否则 null。圈完又往框外补写、包围盒变了时，exam.js 靠它把圈的位置换算到新图上。
   v17（2026-12-07，考试模式阶段 B 审查 + 阶段 C，kit/exam.js v3）：ABOVE 再加交卷确认框 #exSure、看图层 #exSol（开着时网页不收笔；纸收着时 App 的草稿纸按钮也藏，开着时 App 的按钮一直在）；
     浏览器里 snap 的结果多带 box（这张图在纸面上的范围）和 part（写得太长、只取了看得见的那块时为 true），exam.js 交卷裁圈选时拿 box 对、part 的交整张；
     snapFit(key)：这份纸导出会不会太长（'fit' / 'big'，不是当前载入的那份 null）；
     flush 发出去还没回来的那份记在 SENT：readDoc（导出别的题）先等它落地（最多 3 秒），再和电脑上、本机的比 t 取新的（上一题刚换走、POST 还没到时不会导出旧稿）。
   v18（2026-12-07，考试模式终审，kit/exam.js v5；对照套壳 App 1.9 的 InkLayer.swift）：
     App 报的新笔迹范围按纸存（NB，本机 localStorage b2draftNB，最多 300 份）。原因：收纸时网页发 state{open: false, id: null}，
     App 先把题号置空、清画布，再在 closeUI 里报一次 update({bounds: null})；换纸时 load() 先报一次上一张纸的范围，读完盘才报对的。
     以前 NV.bounds 被这些覆盖，刚收起的那份 hasInk / snapBox / snapFit 全变成"没字"。现在：sync 发出的题号一变，就记下这是哪份纸
     （NV.id），App 再报到第 need 次（从收着打开 3 次：load 一次、openUI 一次、读完盘一次；开着换纸 2 次：load 一次、读完盘一次）
     才算这份纸的；算数的每次都存进 NB，收纸 / 换纸那一刻再存一次。hasInk / snapBox / snapFit 对不是"当前打开、已确认"的那份读 NB。
     App 回导出不带 id（36f31b9 那个 1.9 包）时只按 req 认（req 随机起数）；带 id 照旧 req 和 id 都要对上。
     纸上面那几层一出现就立刻报 state，纸收着时也报：App 只在纸收着时按 covered 藏它的草稿纸按钮（开着时按钮一直在，要靠它收纸），
     以前收着时只靠 400 毫秒的轮询。
   v19（2026-12-07，考试模式回看，kit/exam.js v6）：交完卷从成绩单回看时，草稿纸用这次作答这一题的那张（他考试时写的字），不是平时那张：
     成绩单点进的讲解（Board2.review.dk，review.q 是那道题）——S.exam 关着、题号对得上才用；成绩单点开的看图层（题目包的题，Board2.draftSol）。
     优先级：做题屏 draftKey > 看图层 draftSol > 补练（_common）> 回看 review.dk > 平时（题号）。离开回看（回成绩单、关成绩单、从抽屉另开一题、空状态、开始作答）
     这些值跟着变，keyNow 就换回平时那张；hookId 也盯 review / exam / draftSol，纸开着时一变就 watchId 换纸（App 先存上一张再读新的）。
     App 里成绩单点开的看图层带 .ink：不算盖在纸上面的层（ABOVE 里是 #exSol:not(.ink)），App 的草稿纸按钮露着、画布盖住它也能写；
     网页自己画的草稿纸在看图层底下，照旧算盖住。成绩单上网页的草稿纸按钮量不到（App 就藏它的按钮），所以这时报给 App 的按钮位置
     换成看图层顶栏右边的占位 #exSolDb（kit/exam.js v6），App 在那儿画它的草稿纸按钮。
   v20（2026-12-07，草稿纸翻页，kit/exam.js v7；方案 design/考试模式.md "草稿纸翻页"一节）：一道题的草稿是一本，能翻页、能加空白页。
     页的键：平时 <题号>（第 1 页，原来那份）、<题号>_2、<题号>_3……；考试每次作答 x<作答时间戳 12 位>-<题号>[_n]（演示 xd…）。
       键只用字母数字 - _（server.py 的 DRAFT_ID、App 的 InkStore.key 都原样认，不会被截断改名），一眼看得出哪道题、哪次作答、第几页。
     一本里有：有笔迹的页 + 当前场景自己的那页（+ 这一场景里刚加、还没写的页）。没写过字的作答页不进本子。
     顺序：平时的页在前，各次作答按作答时间在后；同一来源按页码。场景（keyNow 原来的优先级）：
       做题屏 draftKey：只有这次作答这道题的页，默认这次最后写过的那页（没写过第一页）；
       看图层 draftSol / 回看 review.dk：整本，默认停在给的那页（exam.js 给交上去的那页）；平时 Board2.id：整本，默认最近写过的那页；补练 _common 不分页。
     翻页 / 加页的控件在工具条 #dtool 里（工具条在 App 的让出区里，纸开着时点得到；按钮照旧抬起就生效，一次点击）：‹ n/N › ＋。只有一页时 ‹ › 灰着（v20.1：整组高度不随页数变，＋ 不挪位置）；补练没有。
       翻页 = 换一张纸：keyNow 换成那一页的键，watchId 照旧（网页报新键，App 先存上一张再读新的）。加页加在当前场景自己的来源里（平时加平时页、做题 / 回看加那次作答的页），
       页码取这一来源已知最大的再加一（加过没写的也算，不重号）。
     整本有哪些页：本机知道的（b2draftPg 记的写过 / 加过的页、NB、本机暂存的 v2）+ 电脑上的 GET /draft/pages?q=<题号>（server.py，按 data/draft/ 的文件列，换设备 / 清了本机也找得回来）。
       有没有字以最新的那条为准（时刻比）：电脑列的、App 报的范围（NB）、本机写 / 清空的记录、本机暂存的 v2；浏览器里正开着的那张、App 里正开着且已读完盘的那张以现在为准。
       App 离线时电脑那份拿 App 缓存的旧回复或 504，只用本机知道的，照样能翻。
     最后写字的时刻：App 读完这张纸以后再报的范围（不是读盘那几次）有字 = 写了一笔；浏览器里抬笔；再和电脑上那份存盘的时刻取晚的。
     打开草稿纸先 load 再报 state（以前先按上一张的键报了一次，App 会先读上一张再换，换纸时的范围计数会被打乱）。
   v20.1（2026-12-07，独立审查后）：App 回报的"写了一笔"只认 undo === true（读盘、换纸、从电脑拉回、收纸前 App 都先清撤销记录，报的是 false）；
     换纸后 App 还没处理到这次换纸之前来的 undo = true 记在上一张（抬笔后马上翻页）。平时场景不默认停在还在做 / 图没传完的那次作答的页（Kit.exam.busyDrafts）。
     复核后：NV.prev 是"App 画布上现在那张"——App 还没回过话（NV.n === 0）又换一次纸，prev 不跟着改（抬笔后连点两下 ›，那一笔不再记到中间路过的那页）；
     连翻回到原来那页（› 再 ‹）时 prev 和 id 一样，那一笔也记在它身上。
   v22（2026-12-12，换题后纸上留着上一题草稿的一部分；草案 examux/bug/patch.md）：
     1 load() 换上占位稿当场 render()：网页自己那层画布上一张纸的样子马上擦掉，不等电脑那份回来（浏览器里整张旧字会留到 GET /draft 回来）。
     2 App 里：App 读完这张纸（update 报到第 need 次）而且报的是空纸（范围是空的）时，隔两帧用 1.9 已有的 zoomTo 以屏幕中心为准放大 5%，
       150 毫秒后推回原来的取景窗，逼 PencilKit 按现在的笔迹重画瓦片（推断：收纸时清画布和藏起来在同一拍，旧瓦片可能留着）。有笔迹的纸 App 自己会换笔迹重画，
       而且推缩放看得见，不推；隔的那两帧里 App 又报这张纸有笔迹了、网页这层有旧稿（v2 笔画，等电脑那份回来再看）也不推。推之前 App 报过落笔就不推；
       推出去以后落笔：等笔停 800ms 再推回。推出去以后 App 报来的取景窗既不是推到的也不是原来的（他自己挪了纸）：不推回。换纸 / 收纸前先推回。
       一次只推一个（上一次没收尾不叠推），推到的取景窗不进网页的 V（工具条缩放数字不闪、什么记录里都不存它），下一次推的"原来的取景窗"不会拿推过的。
       localStorage b2inkNudge = '0' 关掉（真机对比用）。
   v23（2026-12-12，长草稿分块交卷；方案 .claude/tmp/snapbig/design.md 第 5 节，网页 ↔ App 约定 snapbig/contract.md）：
     1 snap(key, {max, rect, scale})：给了纸面范围 rect = [x0, y0, x1, y1] 就"按范围导出"：不走"超过 3000 只取看得见的那块"，
       缩放 s = scale（夹在 0.25–3），没给按 min(max / 最长边, 3)，最长边 × s 超过 max 再按上限缩；回 box = rect、part = false、scale = s；
       rect 里一笔都没有回 {ok: false, why: 'empty'}；rect 不合格回 why: 'error'。浏览器在 snapV2 里自己画；App 只在 B2Native.snapRect === true（1.10 起）时转发，
       旧 App（1.9，没有 snapRect）不发 rect、直接回 why: 'error'（1.9 会忽略 rect 照老规矩导，图的范围就不对了）。
       浏览器、1.10 的回复（不管给没给 rect）多带 bounds（这页笔迹的范围），1.10 的还带 box / part / scale（contract.md 第 4 节）；1.9 的回复照旧只有 {ok, data, w, h}。
     2 snapTiles(key, {bounds, rect, tileW: 2000, tileH: 1400, overlap: 120, px: 2500, maxTiles: 16})：长纸切块。只在"精确后端"（tileable()：浏览器，或带 snapRect 的 App）能做，
       别的回 {ok: false, why: 'error'}。范围 = rect（圈的那块）或这页笔迹范围四周留 40；横块 2000×1400 和竖块 1400×2000 哪个块数少用哪个（一样多按屏幕横竖）；
       每个方向均匀摆开、首尾贴边、相邻至少重叠 120；块数超过 16 把块等比放大到装得下（squeezed）。每块按 px / 块的长边（1.25 像素 / 纸面单位）导出，
       空格子（rect 里没有笔迹）丢掉，剩下的从上到下、从左到右编号 1…n；总览 = 整个范围（最长边 px）。有一块导不出整个回 error（exam.js 退回一张图的老做法）。
       回 {ok: true, over: {data, w, h, box}, tiles: [{i, data, w, h, box}], exact: true, mode: 'v2' | 'rect', squeezed, bounds, region}。
       App 里这页只有旧 v2 笔迹（App 报空、bounds 是 null）时整页按浏览器的办法画。
     3 longOf(bounds)：笔迹范围四周留 40 后最长边超过 2000 = 长纸（要分块；2.2 节看得清的线）。tileGrid(范围, o) 只算块（测试用）。
     4 B2Native.ghostFix === true（App 1.10 自己换画布去残影）：v22 的推缩放（retile）不再做；没有这个标记照旧推。
*/
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const B = () => window.Board2;
  const U = (k) => (B() && B().api ? B().api.U(k) : '');
  const UIKEY = 'b2draftUI', LKEY = 'b2draft:';
  const COLORS = ['ink', 'red', 'blue', 'green'];
  const PAL = {
    night: { ink: '#f0efec', red: '#f0776f', blue: '#7fb2e5', green: '#74c491' },
    day: { ink: '#1f1d1a', red: '#c33a32', blue: '#2b64a3', green: '#2a7f4a' },
  };
  const PEN_W = 2.6, ERASE_W = 26, ZMIN = 0.05, ZMAX = 30, GAP = 160, PALM_MS = 350;
  const rd = (v) => Math.round(v * 2) / 2;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const theme = () => (document.documentElement.dataset.theme === 'day' ? 'day' : 'night');
  const stored = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const clampZ = (z) => Math.max(ZMIN, Math.min(ZMAX, z));
  const dpr = () => window.devicePixelRatio || 1;

  /* ---------- 原生笔迹（iPad 套壳 App） ---------- */
  const NI = () => !!(window.B2Native && window.B2Native.ink && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.b2ink);
  const tell = (m) => { try { window.webkit.messageHandlers.b2ink.postMessage(m); } catch (e) {} };
  const ui = Object.assign({ alpha: 1, finger: false, color: 'ink', tool: 'pen', side: 'r', y: 0.5 }, stored(UIKEY, {}));
  const saveUI = () => store(UIKEY, ui);
  const D = { clears: [], open: false, id: null, doc: null, hist: [], cur: null, lastPen: 0, lastDraw: 0, server: null, dirty: false, vdirty: false, saveT: 0, tok: 0, warned: false,
    W: innerWidth, H: innerHeight, rms: 0, xf: null, stats: { renders: 0, drawn: 0 } };
  const V = { x: 0, y: 0, z: 1 };   // 取景窗：屏幕 = 纸面 × z + (x, y)

  /* ---------- 界面 ---------- */
  const ICO = {
    btn: '<path d="M4 20l1.2-4.6L15.6 5a2.1 2.1 0 0 1 3 3L8.2 18.4zM13.8 6.8l3 3"/><path d="M13 20h7"/>',
    grip: '<circle cx="9" cy="7" r="1.3"/><circle cx="15" cy="7" r="1.3"/><circle cx="9" cy="12" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="9" cy="17" r="1.3"/><circle cx="15" cy="17" r="1.3"/>',
    pen: '<path d="M4 20l1.2-4.6L15.6 5a2.1 2.1 0 0 1 3 3L8.2 18.4z"/>',
    eraser: '<path d="M8.5 19.5h11M5.2 14.8l8.6-8.6a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8l-7.3 7.3a3 3 0 0 1-2.1.9H8.5l-3.3-3.3a1 1 0 0 1 0-1.3zM10 10l5 5"/>',
    undo: '<path d="M9 14L4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3"/>',
    more: '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    clear: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
    prev: '<path d="M14.5 6l-6 6 6 6"/>', next: '<path d="M9.5 6l6 6-6 6"/>', add: '<path d="M12 6v12M6 12h12"/>',   // v20 翻页
  };
  const svg = (k) => `<svg viewBox="0 0 24 24">${ICO[k]}</svg>`;
  const root = document.createElement('div'); root.id = 'draft'; root.className = 'draft';
  root.innerHTML = '<div class="dpaper"></div><canvas class="dcv"></canvas>';
  const paper = root.firstChild, cv = root.lastChild, ctx = cv.getContext('2d');
  const btn = document.createElement('button'); btn.id = 'draftBtn'; btn.className = 'ic dbtn'; btn.innerHTML = svg('btn');
  const tool = document.createElement('div'); tool.id = 'dtool'; tool.className = 'dtool';
  tool.innerHTML = `<div class="dgrip" data-a="grip" role="separator">${svg('grip')}</div>`
    + `<div class="dpg one" hidden><button class="ic" data-a="pgPrev">${svg('prev')}</button><span class="dpn"></span><button class="ic" data-a="pgNext">${svg('next')}</button><button class="ic" data-a="pgAdd">${svg('add')}</button></div>`   // v20 翻页
    + `<button class="ic" data-a="pen">${svg('pen')}</button><button class="ic" data-a="eraser">${svg('eraser')}</button>`
    + `<button class="ic dcol" data-a="color"><i></i></button><button class="ic" data-a="undo">${svg('undo')}</button>`
    + `<button class="ic dclr" data-a="clear">${svg('clear')}</button>`
    + '<div class="dal" data-a="alpha" role="slider" aria-valuemin="0" aria-valuemax="100"><i></i><b></b></div>'
    + '<button class="dzm" data-a="zoom"><span>100%</span></button>'
    + `<button class="ic" data-a="more">${svg('more')}</button><button class="ic" data-a="close">${svg('close')}</button>`
    + `<div class="dpop dpal" data-p="color">${COLORS.map((c) => `<button class="ic" data-c="${c}"><i></i></button>`).join('')}</div>`
    + '<div class="dpop dmore" data-p="more"><button class="dfin" data-a="finger" role="switch"><span></span><i></i></button></div>'
    + '<div class="dpop dsure" data-p="sure" aria-hidden="true"><span></span></div>';
  const T = (a) => tool.querySelector(`[data-a="${a}"]`);
  if (NI() && (+window.B2Native.v || 0) >= 4) { const st = document.createElement('style'); st.textContent = '#draftBtn{visibility:hidden!important}'; document.head.appendChild(st); }   // 旧版 App（v < 4）没有自己的按钮，不能藏   // 原生笔迹：草稿纸按钮用 App 的（盖在同一处），这颗只占位
  function mount() { document.body.appendChild(root); placeBtn(); document.body.appendChild(tool); watchFb(); labels(); paintTool(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();

  function labels() {
    const set = (el, k) => el && el.setAttribute('aria-label', U(k));
    btn.setAttribute('aria-label', U(D.open ? 'ui.draft.close' : 'ui.draft.open'));
    ['grip', 'pen', 'eraser', 'color', 'undo', 'alpha', 'more', 'close'].forEach((a) => set(T(a), 'ui.draft.' + a));
    tool.querySelectorAll('.dpal [data-c]').forEach((b) => set(b, 'ui.draft.c.' + b.dataset.c));
    const sure = T('clear').classList.contains('sure');
    T('clear').setAttribute('aria-label', U(sure ? 'ui.draft.clearSure' : 'ui.draft.clear'));
    tool.querySelector('.dsure span').textContent = U('ui.draft.clearSure');
    T('finger').querySelector('span').textContent = U('ui.draft.finger');
    paintZoom(true); paintUndo();
  }
  let lt = 0; const lw = setInterval(() => { const b = B(); if ((b && b.ui && b.ui.ui) || ++lt > 80) { clearInterval(lw); labels(); } }, 250);   // kit/ui.json 到了再写字

  function paintTool() {
    const pal = PAL[theme()];
    root.style.setProperty('--da', String(ui.alpha));
    T('pen').classList.toggle('on', ui.tool === 'pen'); T('eraser').classList.toggle('on', ui.tool === 'eraser');
    T('color').querySelector('i').style.background = pal[ui.color];
    tool.querySelectorAll('.dpal [data-c]').forEach((b) => { b.querySelector('i').style.background = pal[b.dataset.c]; b.classList.toggle('on', b.dataset.c === ui.color); });
    const al = T('alpha'); al.style.setProperty('--v', String(ui.alpha)); al.setAttribute('aria-valuenow', String(Math.round(ui.alpha * 100)));
    T('finger').classList.toggle('on', !!ui.finger); T('finger').setAttribute('aria-checked', String(!!ui.finger));
    paintUndo(); sync();
  }
  const pctOf = (z) => (z < 0.095 ? Math.round(z * 1000) / 10 : Math.round(z * 100));
  let lastPct = null;
  function paintZoom(force) {
    const n = pctOf(V.z); if (n === lastPct && !force) return; lastPct = n;
    const b = T('zoom'); b.querySelector('span').textContent = n + '%';
    b.setAttribute('aria-label', String(U('ui.draft.zoom') || '').replace('{n}', n));
  }
  let RT = null;   // v22：推缩放还没收尾的那一次（见 retile）
  const NV = { undo: false, bounds: null, id: null, n: 0, need: 0, prev: null };   // App 回报的：新笔迹能不能撤销、新笔迹在纸面上的范围 [x0, y0, x1, y1]；id / n / need 见 v18；prev：换纸前那张（v20.1）
  /* v18：App 报的范围按纸存（App 收纸后报 null、换纸时先报上一张的，见头注释）。NB = {纸: {b: [x0, y0, x1, y1] | null, t}} */
  const NBKEY = 'b2draftNB', NB = stored(NBKEY, {});
  const okB = (b) => (Array.isArray(b) && b.length === 4 && b.every((v) => v !== null && v !== '' && isFinite(+v)) ? b.map(Number) : null);
  let nbT = 0;
  function keepNB(id, b) {
    if (!id) return;
    NB[id] = { b: okB(b), t: Date.now() };
    clearTimeout(nbT); nbT = setTimeout(saveNB, 200);
  }
  function saveNB() {
    clearTimeout(nbT); nbT = 0;
    const ks = Object.keys(NB); if (ks.length > 300) ks.sort((a, c) => NB[a].t - NB[c].t).slice(0, ks.length - 300).forEach((k) => delete NB[k]);
    store(NBKEY, NB);
  }
  addEventListener('pagehide', () => { if (nbT) saveNB(); });
  const nvOK = () => !!NV.id && NV.n >= NV.need;   // App 已经读完这份纸、报的是它的
  /* 这份纸在 App 里新笔迹的范围：{b: 范围 | null}；不知道（App 里没打开过、本机没存过，或者不在 App 里）→ null */
  function natB(id) { if (!NI()) return null; if (NV.id === id && nvOK()) return { b: okB(NV.bounds) }; return NB[id] ? { b: okB(NB[id].b) } : null; }
  function paintUndo() { T('undo').disabled = NI() ? !NV.undo : !D.hist.length; }
  /* 纸上面那几层（工具条、草稿纸按钮、弹层、问答面板、抽屉……）在屏幕上的位置：App 在这些地方不收笔、不显示新字 */
  /* 键盘弹出时页面会在屏幕上整体错开（visualViewport.offsetTop）：报给 App 的位置要换成屏幕上的 */
  const vvOff = () => { const v = window.visualViewport; return v ? [v.offsetLeft || 0, v.offsetTop || 0] : [0, 0]; };
  function aboveRects() {
    const o = vvOff(), out = [], add = (el) => { if (!el) return; const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) out.push([r.left - o[0], r.top - o[1], r.width, r.height]); };
    if (!tool.classList.contains('dhide')) {
      if (D.toolGoal && !tool.classList.contains('moving')) { const g = D.toolGoal; out.push([g[0] - o[0], g[1] - o[1], g[2], g[3]]); }   // 过渡还没走完也报它要到的地方
      else add(tool);
    }
    if (!NI()) add(btn); tool.querySelectorAll('.dpop.on').forEach(add); add($('.toast.on'));
    ABOVE.forEach((k) => { const el = $(k); if (el && el.classList.contains('on')) add(el); });
    return out;
  }
  let lastSent = '';
  function sync(force) {
    if (!NI()) return;
    const br = (document.querySelector('#exSol.ink.on #exSolDb') || btn).getBoundingClientRect();   // v19：成绩单点开的看图层：按钮放在它顶栏右边的占位
    /* 网页的草稿纸按钮在 App 里只占位；它所在的地方被抽屉、问答面板这些层盖住时告诉 App，App 的按钮也跟着藏（和网页按钮被盖住一样）。
       App 只在纸收着时照 covered 藏（InkLayer.swift placeToggle）；纸开着时它的按钮一直在（要靠它收纸），开着时只挪开、不压让出区 */
    let covered = false;
    try {   // 按钮本身 visibility:hidden，取它中心点下面看得见的那个元素：属于这几层之一就是被盖住了
      if (br.width > 0) { const hit = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2); covered = !!(hit && ABOVE.some((k) => { const el = hit.closest(k); return !!el && el.classList.contains('on'); })); }
    } catch (e) {}
    const m = { k: 'state', open: D.open, id: D.open ? D.id : null, tool: ui.tool, color: ui.color, finger: !!ui.finger, theme: theme(), view: { x: V.x, y: V.y, z: V.z }, rects: D.open ? aboveRects() : [],
      btn: [br.left - vvOff()[0], br.top - vvOff()[1], br.width, br.height], covered, labels: { open: U('ui.draft.open'), close: U('ui.draft.close') } };
    const js = JSON.stringify(m); if (js === lastSent && !force) return; lastSent = js; m.ts = Date.now();   // ts：发出时刻（App 量"晚到"用），不参与比较
    if (m.id !== NV.id) {   // v18：收纸 / 换纸：这份纸最后的范围先存下（App 收到以后会报 null 或上一张的）；之后报到第 need 次才算新的这份
      if (NV.id && nvOK()) keepNB(NV.id, NV.bounds);
      /* 复核：prev = App 画布上现在那张。App 自上次换纸还没回过话（n === 0）就又换：它还没处理到上一次换纸，画布还是 prev，不改 */
      NV.need = NV.id ? 2 : 3; if (NV.n > 0 || !NV.prev) NV.prev = NV.id; NV.id = m.id; NV.n = 0;
      if (RT) rtEnd(RT);   // v22：推着缩放就换纸 / 收纸：先推回（App 按到达顺序处理，存上一张时已经是原来的取景窗）
      if (m.id) ZW = { v: { x: m.view.x, y: m.view.y, z: m.view.z }, seq: natSeq };   // 新那张纸的取景窗随 state 发过去，App 回话之前按它算
    }
    tell(m);
  }
  function flash(a) { const b = T(a); tool.querySelectorAll('.flash').forEach((x) => x.classList.remove('flash')); void b.offsetWidth; b.classList.add('flash'); clearTimeout(b._ft); b._ft = setTimeout(() => b.classList.remove('flash'), 700); }

  /* 工具条的位置：贴左边或右边，竖着的位置按屏幕高度的比例记；横屏问答面板开着时贴右边的让到面板左边，竖屏不压面板。
     2026-11-22 动画走查：面板一开关（类名、宽度、高度变量一变）当场按面板“到位以后”的大小算出工具条的目标位置，用 transform 过渡过去，
     和面板同一档时长、同一条缓动（draft.css），同一帧起步、同一帧到位。 */
  const portrait = () => matchMedia('(orientation: portrait)').matches;
  const cssVar = (el, k) => parseFloat(getComputedStyle(el).getPropertyValue(k)) || 0;
  function fbGoal() {   // 问答面板到位以后占的地方：横屏给左边沿 x，竖屏给上沿 y；没开给 null
    const fb = $('#fbp'); if (!fb || !fb.classList.contains('on')) return null;
    const W = innerWidth, H = innerHeight, wide = fb.classList.contains('wide'), de = document.documentElement;
    if (!portrait()) {
      const w = wide ? Math.max(300, Math.min(W * 0.66, 820)) : Math.max(300, Math.min(W * 0.4, cssVar(de, '--fbw') * W / 100 || W * 0.34));
      return { x: W - w };
    }
    const kb = parseFloat(fb.style.getPropertyValue('--kb')) || 0;
    const h = wide ? H - kb - 56 : Math.min((cssVar(de, '--fbh') || 50) * H / 100, H - kb - 8);
    return { y: H - kb - h };
  }
  function layout() {
    if (!tool.classList.contains('on') || tool.classList.contains('moving')) return;
    const W = innerWidth, H = innerHeight, g = fbGoal();
    let top = 8, bot = H - 8, right = W;
    if (g) { if (g.x != null) right = g.x; else bot = Math.min(bot, g.y - 8); }
    /* 放不下（竖屏问答面板开着、屏幕矮）：先收紧（间距、透明度竖条变短）；还放不下（比如问答面板放大了）就整个收起，
       面板缩回去再出现。收起时不报给 App（App 的开关按钮还在，照样能收起草稿纸）。不折成多列：多列会盖住面板上的按钮。 */
    tool.classList.remove('dtight');
    if (tool.offsetHeight > bot - top) tool.classList.add('dtight');
    const hide = tool.offsetHeight > bot - top;
    if (hide && !tool.classList.contains('dhide')) closePops();
    tool.classList.toggle('dhide', hide);
    const h = tool.offsetHeight, w = tool.offsetWidth;
    const x = Math.round(ui.side === 'l' ? 10 : right - w - 10), y = Math.round(Math.max(top, Math.min(bot - h, ui.y * H - h / 2)));
    tool.style.setProperty('--dx', x + 'px'); tool.style.setProperty('--dy', y + 'px'); tool.dataset.side = ui.side;
    D.toolGoal = [x, y, w, h];
    sync();   // 报的就是算出来的目标位置（aboveRects 用 D.toolGoal），不用等过渡走完
  }
  /* 全局按钮放进问答气泡那一组（.fbx）的最左边，和气泡一起排版、一起移动；被问答面板 / 原卷浮层盖住时自然被盖住（层的高低在 draft.css）。
     没有题的空页只留它（shell.css）；.fbx 不在（别的页面）才放在 body 右上角。 */
  function placeBtn() {
    const fx = $('.fbx');
    if (fx) { if (btn.parentNode !== fx) fx.insertBefore(btn, fx.firstChild); }
    else if (btn.parentNode !== document.body) { document.body.appendChild(btn); Object.assign(btn.style, { position: 'fixed', right: '16px', top: '12px' }); }
  }
  setInterval(() => { layout(); if (!D.open) keyNow(); watchId(); sync(); }, 400);   // v20：纸收着时也认一下场景（先去电脑上取这道题有哪些页）
  /* 纸上面那几层（问答面板、抽屉、原卷、提示条、考试的浮层）一出现 / 消失就立刻报给 App，不等上面 400 毫秒的轮询。
     开着时报的是让出区（rects）；收着时报的是 covered（App 只在收着时按它藏草稿纸按钮，开着时按钮一直在） */
  if (NI()) {
    const isAbove = (t) => t && t.nodeType === 1 && (ABOVE.some((k) => t.matches(k)) || t.id === 'exSol' || t.classList.contains('toast'));
    new MutationObserver((ms) => { if (ms.some((m) => isAbove(m.target))) sync(); })   // v18：纸收着时也报（App 收着时才按 covered 藏按钮）
      .observe(document.documentElement, { attributes: true, attributeFilter: ['class'], subtree: true });
    new MutationObserver(() => { if (D.open) sync(); }).observe(document.body || document.documentElement, { childList: true });
  }
  /* 诊断（App 里）：网页主线程有没有被卡住——每 50 毫秒打一次拍，两拍之间隔了 250 毫秒以上就记下"从几点起卡了多久"；
     草稿纸自己的几个函数（重画、报状态）超过 30 毫秒也记一笔。App 的状态探针读 window.__b2perf。 */
  if (NI()) {
    const P = window.__b2perf = { gaps: [], slow: [] }; let beat = performance.now(), bt = 0;
    /* 只在草稿纸开着时打拍（open / close 里开关） */
    P.start = () => { if (bt) return; beat = performance.now(); bt = setInterval(() => { const n = performance.now(); const gp = n - beat; if (gp > 250 || (window.__b2shotmode && gp > 100)) { const g = Math.round(performance.timeOrigin + beat) + '+' + Math.round(gp); if (gp > 250) { P.gaps.push(g); if (P.gaps.length > 12) P.gaps.shift(); } if (window.__b2shotmode) try { window.webkit.messageHandlers.b2shell.postMessage({ k: 'clicklog', v: 'web main blocked ' + g }); } catch (e) {} } beat = n; }, 50); };
    P.stop = () => { clearInterval(bt); bt = 0; };
    if (window.__b2shotmode) P.start();   // 云端测试（截图模式）：草稿纸收着也打拍，查"收起后第一下点页面晚"这类事（平时只在开着时跑）
    P.stop0 = P.stop; if (window.__b2shotmode) P.stop = () => {};
    P.time = (name, f) => function () { const t0 = performance.now(); try { return f.apply(this, arguments); } finally { const d = performance.now() - t0; if (d > 30) { P.slow.push(name + '@' + Math.round(performance.timeOrigin + t0) + '+' + Math.round(d)); if (P.slow.length > 12) P.slow.shift(); } } };
  }
  (function hookId() {   // 原生笔迹：Board2.id / Board2.mock 一被改就立刻 watchId（不然换题后最长 0.4 秒内写的字会记到上一题）
    const S = B(); if (!NI() || !S || S.__b2DraftHook) return; S.__b2DraftHook = 1;
    ['id', 'mock', 'draftKey', 'review', 'exam', 'draftSol'].forEach((k) => {   // v19：回看（成绩单点进的讲解、看图层）也换纸
      let v = S[k];
      try {
        Object.defineProperty(S, k, { configurable: true, enumerable: true, get() { return v; },
          set(n) { const ch = n !== v; v = n; if (ch && D.open) Promise.resolve().then(watchId); } });
      } catch (e) {}
    });
  })();   // 兜底；正常情况下面板一变就已经算好了
  /* 转屏 / 窗口变了：屏幕中心对着纸面上的同一个点，缩放不变 */
  addEventListener('resize', () => {
    const W = innerWidth, H = innerHeight;
    if (NI()) { D.W = W; D.H = H; layout(); if (D.open) { size(); render(); } return; }   // 原生笔迹：取景窗由 App 定（它转屏时自己保持中心），转完会把新的告诉这里
    if (D.doc && (W !== D.W || H !== D.H)) {
      const cx = (D.W / 2 - V.x) / V.z, cy = (D.H / 2 - V.y) / V.z;
      D.W = W; D.H = H; setView(W / 2 - cx * V.z, H / 2 - cy * V.z, V.z, true);
    } else { D.W = W; D.H = H; }
    layout(); if (D.open) { size(); render(); } sync();
  });
  function watchFb() {
    const fb = $('#fbp'); if (!fb) return;
    const mo = new MutationObserver(() => { tool.classList.toggle('fbsize', fb.classList.contains('sizing')); layout(); });
    mo.observe(fb, { attributes: true, attributeFilter: ['class', 'style'] });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });   // --fbw / --fbh（kit/ask.js 的 applySize）
  }

  /* ---------- 打开、收起、换题 ---------- */
  /* 现在是哪个场景、这个场景自己的那页（keyNow 原来的优先级：做题屏 draftKey > 看图层 draftSol > 补练 _common > 回看 review.dk > 平时题号）；补练、没题 → null（不分页） */
  function sceneOf() {
    const b = B(); if (!b) return null;
    if (b.draftKey) return { t: 'exam', key: b.draftKey };   // 考试模式做题屏（kit/exam.js）
    if (b.draftSol) return { t: 'sol', key: b.draftSol };   // v19：成绩单点开的看图层（题目包的题）：这次作答这一题的那张
    if (b.mock) return null;
    const rv = !b.exam && b.review; if (rv && rv.dk && rv.q === b.id) return { t: 'rv', key: rv.dk };   // v19：成绩单点进的讲解：这次作答这一题的那张
    return b.id ? { t: 'plain', key: b.id } : null;
  }
  const keyNow = () => {
    const sc = sceneOf(); if (!sc) return '_common';
    const bk = book(sc);
    return bk ? bk.cur : sc.key;
  };

  /* ---------- v20 翻页：一题一本（规矩见头注释 v20） ---------- */
  const DEMO = /[?&]exam=demo(?:&|$)/.test(location.search);
  const QID = /^(?:m?\d{4}|wd\d)-[0-9A-Za-z-]{1,20}$/;
  const PKEY = /^(?:(xd?\d{12})-)?(.+?)(?:_(\d{1,3}))?$/;
  const PG_MAX = 99;   // 一个来源最多加到第几页
  /* 键 → {k, run（作答前缀，平时为空）, q（题号）, n（第几页）, base（这一来源第 1 页的键）, ts（作答时间戳，排先后用）}；不是题的键 → null */
  function pgOf(k) {
    if (typeof k !== 'string') return null;
    const m = PKEY.exec(k); if (!m || !QID.test(m[2])) return null;
    const n = m[3] ? +m[3] : 1; if (m[3] && n < 2) return null;
    const run = m[1] || '';
    return { k, run, q: m[2], n, base: (run ? run + '-' : '') + m[2], ts: run.replace(/^xd?/, '') };
  }
  const pgKey = (base, n) => (n > 1 ? base + '_' + n : base);
  /* 本机记的页：{键: {w: 最后写字的时刻, c: 清空的时刻, a: 加这一页的时刻}}（毫秒） */
  const PGKEY = 'b2draftPg', PG = stored(PGKEY, {});
  let pgT = 0;
  function pgSet(k, o) { if (!pgOf(k)) return; PG[k] = Object.assign({}, PG[k], o); clearTimeout(pgT); pgT = setTimeout(pgSave, 300); }
  function pgSave() {
    clearTimeout(pgT); pgT = 0;
    const ks = Object.keys(PG), t = (k) => Math.max(PG[k].w || 0, PG[k].c || 0, PG[k].a || 0);
    if (ks.length > 1500) ks.sort((a, c) => t(a) - t(c)).slice(0, ks.length - 1500).forEach((k) => delete PG[k]);
    store(PGKEY, PG);
  }
  addEventListener('pagehide', () => { if (pgT) pgSave(); });
  /* 电脑上列出来的（GET /draft/pages）：{题号: {at, p: 正在取, pages: {键: {t, ink}} | null}} */
  const SL = {}; let slOff = false;
  function fetchPages(q, force) {
    const s = SL[q] || (SL[q] = { at: 0, p: null, pages: null });
    if (s.p) return s.p;
    if (slOff || (!force && Date.now() - s.at < 10000)) return Promise.resolve(s.pages);
    s.p = fetch('draft/pages?q=' + encodeURIComponent(q) + '&t=' + Date.now()).then(async (r) => {
      if (r.status === 404) { slOff = true; return s.pages; }   // 8409 还是旧 server.py：不再问，只用本机知道的
      if (!r.ok) return s.pages;   // App 离线又没缓存（504）、没连上：只用本机知道的
      const j = await r.json().catch(() => null); if (!j || !Array.isArray(j.pages)) return s.pages;
      const out = {};
      j.pages.forEach((x) => {
        const p = x && pgOf(x.k); if (!p || p.q !== q) return;
        const o = out[x.k] || { t: 0, ink: false }; o.t = Math.max(o.t, +x.t || 0); o.ink = o.ink || !!x.ink; out[x.k] = o;   // 同一页 v2 和 pk 两份：有一份有字就算有
      });
      const old = s.pages || {};
      Object.keys(old).forEach((k) => { if (old[k].loc && (!out[k] || old[k].t > out[k].t)) out[k] = old[k]; });   // 本机刚存上去、列表里还是旧的：留本机记的
      s.pages = out; s.at = Date.now(); return out;
    }).catch(() => s.pages).finally(() => { s.p = null; bookRefresh(q); });
    return s.p;
  }
  /* 浏览器里存上电脑的那一页：列表里跟着改（不用等下一次去电脑上取） */
  function slNote(k, doc) { const p = pgOf(k); if (!p) return; const s = SL[p.q] || (SL[p.q] = { at: 0, p: null, pages: null }); s.pages = s.pages || {}; s.pages[k] = { t: doc.t || Date.now(), ink: docInk(doc), loc: true }; }
  const docInk = (d) => !!d && Array.isArray(d.s) && d.s.some((x) => x && !x.e);
  function here(id) { return D.id === id && !!D.doc && !D.doc.ph; }
  /* 一页：有没有字（true / false / null 不知道）、最后写字的时刻 w */
  function pinfo(k) {
    const p = pgOf(k), s = p && SL[p.q] && SL[p.q].pages ? SL[p.q].pages[k] : null, g = PG[k] || {}, nb = NI() ? NB[k] : null;
    const ev = [];   // [时刻, 有没有字]：取最新的那条
    if (s) ev.push([s.t || 0, !!s.ink]);
    if (nb) ev.push([nb.t || 0, !!okB(nb.b)]);
    if (g.w) ev.push([g.w, true]);
    if (g.c) ev.push([g.c, false]);
    const loc = stored(LKEY + k, null); if (loc && loc.doc) ev.push([loc.doc.t || 0, docInk(loc.doc)]);
    let ink = null, t = -1;
    ev.forEach(([tt, v]) => { if (tt >= t) { t = tt; ink = v; } });
    if (!NI() && here(k)) ink = docInk(D.doc) || !!(D.cur && D.cur.st && !D.cur.st.e && D.cur.st.p.length);   // 浏览器里正开着的这张：以现在为准
    if (NI() && NV.id === k && nvOK()) ink = !!okB(NV.bounds);   // App 里正开着、读完盘的这张：以 App 刚报的为准
    return { ink, w: Math.max(g.w || 0, s && s.ink ? s.t || 0 : 0) };
  }
  /* 这道题本机 + 电脑知道的所有页的键（run 不是 null 时只要这一次作答的）；演示的作答（xd）只在演示里算 */
  function keysOf(q, run) {
    const ks = new Set();
    const add = (k) => { const p = pgOf(k); if (p && p.q === q && (run === null || p.run === run) && (DEMO || !p.run.startsWith('xd'))) ks.add(k); };
    const s = SL[q] && SL[q].pages; if (s) Object.keys(s).forEach(add);
    Object.keys(PG).forEach(add); Object.keys(NB).forEach(add);
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf(LKEY) === 0) add(k.slice(LKEY.length)); } } catch (e) {}
    return ks;
  }
  const byOrder = (a, b) => (a.run ? 1 : 0) - (b.run ? 1 : 0) || (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0) || (a.run < b.run ? -1 : a.run > b.run ? 1 : 0) || a.n - b.n;
  /* 一本：有字的页 + keep 里的（场景自己的那页、刚加的、正在看的），排好序 */
  function listFor(q, run, keep) {
    const ks = keysOf(q, run), kp = new Set(keep.filter((k) => { const p = pgOf(k); return p && p.q === q && (run === null || p.run === run); }));
    kp.forEach((k) => ks.add(k));
    return [...ks].map((k) => Object.assign({}, pgOf(k), pinfo(k))).filter((x) => x.ink === true || kp.has(x.k)).sort(byOrder);
  }
  /* 当前这本：sig = 场景 + 自己的那页；cur 正在看的那页；touched 这一场景里翻过 / 加过（电脑的列表晚到时不再替他换页） */
  const BK = { sig: null, t: null, q: null, run: null, own: null, cur: null, list: [], added: [], touched: false };
  const bkKeep = () => [BK.own, BK.cur, ...BK.added];
  function bkList() { BK.list = listFor(BK.q, BK.run, bkKeep()); }
  const busyRuns = () => { try { return Kit.exam && Kit.exam.busyDrafts ? new Set(Kit.exam.busyDrafts()) : null; } catch (e) { return null; } };   // exam.js v7.1：还在做 / 图没传完的作答前缀
  function bkDefault() {
    if (BK.t === 'rv' || BK.t === 'sol') return BK.own;   // 回看：exam.js 给的那页（交上去的那页）
    const busy = BK.t === 'plain' ? busyRuns() : null;   // v20.1：平时不默认停在还有图没传完 / 还在做的那次作答的页（翻得到），免得平时写的字混进待补传的图
    let best = null; BK.list.forEach((x) => { if (x.ink === true && x.w > 0 && !(busy && x.run && busy.has(x.run)) && (!best || x.w > best.w)) best = x; });   // 做题屏 / 平时：最后写过的那页
    return best ? best.k : BK.own;
  }
  function book(sc) {
    const p = pgOf(sc.key); if (!p) return null;   // 不是题的键（不该有）：不分页
    const sig = sc.t + '|' + sc.key;
    if (BK.sig !== sig) {
      Object.assign(BK, { sig, t: sc.t, q: p.q, run: sc.t === 'exam' ? p.run : null, own: sc.key, cur: null, added: [], touched: false });
      bkList(); BK.cur = bkDefault(); bkList();
      fetchPages(p.q); paintPager();
    }
    return BK;
  }
  /* 电脑的列表到了：本子重排；还没翻过、纸收着时默认页跟着换（纸开着不替他换，免得写到一半纸没了） */
  function bookRefresh(q) {
    if (!BK.sig || BK.q !== q) return;
    bkList();
    if (!BK.touched && !D.open) { BK.cur = bkDefault(); bkList(); }
    paintPager();
  }
  function curBook() { const sc = sceneOf(); return sc ? book(sc) : null; }
  function goPage(k) {
    const bk = curBook(); if (!bk || !bk.list.some((x) => x.k === k)) return false;
    bk.cur = k; bk.touched = true; bkList(); paintPager(); watchId(); return true;
  }
  function flip(d) { const bk = curBook(); if (!bk) return; const i = bk.list.findIndex((x) => x.k === bk.cur), j = i + d; if (i < 0 || j < 0 || j >= bk.list.length) return; goPage(bk.list[j].k); }
  /* 加一页：加在当前场景自己的来源里（平时 → 平时页，做题 / 回看 → 那次作答的页），页码 = 这一来源已知最大的 + 1，接着翻到它 */
  function nextN(bk) {
    const src = pgOf(bk.own); let n = 1;
    keysOf(bk.q, src.run).forEach((k) => { const p = pgOf(k); if (p.run === src.run && p.n > n) n = p.n; });
    bk.list.forEach((x) => { if (x.run === src.run && x.n > n) n = x.n; });
    return n + 1;
  }
  function addPage() {
    const bk = curBook(); if (!bk) return null;
    const n = nextN(bk); if (n > PG_MAX) return null;
    const k = pgKey(pgOf(bk.own).base, n);
    pgSet(k, { a: Date.now() }); bk.added.push(k);
    bk.cur = k; bk.touched = true; bkList(); paintPager(); watchId();
    return k;
  }
  /* 给 exam.js：key 所在这一来源（o.all：整本）的页，含 key 自己（没字也列） */
  function pagesOf(key, o) {
    const p = pgOf(key); if (!p) return [{ k: key, n: 1, run: '', ink: hasInk(key), w: 0 }];
    return listFor(p.q, o && o.all ? null : p.run, [key]);
  }
  async function pagesAsync(key, o) {
    const p = pgOf(key); if (p) await Promise.race([fetchPages(p.q, true), new Promise((r) => setTimeout(r, 2500))]);
    return pagesOf(key, o);
  }
  /* 写了一笔（App 读完纸以后又报有字 / 浏览器抬笔）、清空了：记本机 */
  function noteWrite(k) { if (pgOf(k)) { pgSet(k, { w: Date.now() }); if (BK.sig && pgOf(k).q === BK.q) { bkList(); paintPager(); } } }
  function noteClear(k) { if (pgOf(k)) { pgSet(k, { c: Date.now() }); if (BK.sig && pgOf(k).q === BK.q) { bkList(); paintPager(); } } }
  /* 工具条上的翻页控件：‹ n/N › ＋；只有一页只出 ＋；没有本子（补练）整个藏起来。高度变了重新排工具条（报给 App 的让出区跟着变） */
  let pgSig = '';
  function paintPager() {
    const el = tool.querySelector('.dpg'); if (!el) return;
    const bk = sceneOf() && BK.sig ? BK : null;
    let sig = 'none';
    if (!bk) el.hidden = true;
    else {
      const N = bk.list.length, i = Math.max(0, bk.list.findIndex((x) => x.k === bk.cur)), cur = bk.list[i];
      el.hidden = false; el.classList.toggle('one', N <= 1);
      const lab = el.querySelector('.dpn'); lab.textContent = (i + 1) + '/' + N; lab.classList.toggle('x', !!(cur && cur.run));   // 作答的页：数字用强调色
      lab.setAttribute('aria-label', String(U('ui.draft.pgN') || '').replace('{n}', i + 1).replace('{m}', N));
      T('pgPrev').disabled = i <= 0; T('pgNext').disabled = i >= N - 1; T('pgAdd').disabled = nextN(bk) > PG_MAX;
      ['pgPrev', 'pgNext', 'pgAdd'].forEach((a) => T(a).setAttribute('aria-label', U('ui.draft.' + a)));
      sig = [N, i, N <= 1].join();
    }
    if (sig !== pgSig) { pgSig = sig; if (D.open) layout(); }
  }
  async function open() {
    /* v20：先定这一页（本子可能这时才建起来，建的时候会重排工具条；纸还没算开着，不会按上一张的键报 state），再换好这一页才报 state
       （以前先按上一张的键报了一次 open，App 会先读上一张再换，换纸时的范围计数会被打乱） */
    const k = keyNow();
    D.open = true; root.classList.add('on'); tool.classList.add('on', 'jump'); btn.classList.add('open'); labels();
    if (window.__b2perf && __b2perf.start) __b2perf.start();
    const ld = k !== D.id || !D.doc ? load(k) : null;
    paintPager();
    size(); layout(); void tool.offsetWidth; tool.classList.remove('jump');   // 刚露出来：直接出现在该在的地方，不从左上角飞过去
    if (ld) await ld; render(); sync(true);
  }
  let lastClose = null;   // 诊断：上一次收起的时刻（墙上毫秒）、那一刻清空确认是不是还挂着
  function close() {
    lastClose = { t: Date.now(), hadSure: T('clear').classList.contains('sure') };
    endTouchAll(); flush(); D.open = false; D.cur = null; closePops(); D.clears = [];
    if (window.__b2perf && __b2perf.stop) __b2perf.stop();
    root.classList.remove('on'); tool.classList.remove('on'); btn.classList.remove('open'); labels(); sync(true);
  }
  btn.addEventListener('click', () => (D.open ? close() : open()));
  function watchId() { if (!D.open) return; const k = keyNow(); if (k !== D.id) { flush(); D.cur = null; load(k).then(() => { render(); sync(true); }); } }

  /* ---------- 存、取、旧格式迁移 ---------- */
  const blank = () => ({ v: 2, t: 0, view: null, s: [], pages: [] });
  const okNum = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  function normStroke(x) {
    if (!x || !Array.isArray(x.p)) return null;
    const p = x.p.map(Number); p.length -= p.length % 3; if (!p.length || p.some((v) => !isFinite(v))) return null;
    const o = Array.isArray(x.o) ? x.o : [0, 0];
    return { c: COLORS.includes(x.c) ? x.c : 'ink', w: okNum(+x.w, x.e ? ERASE_W : PEN_W), e: x.e ? 1 : 0, k: okNum(+x.k, 1) > 0 ? okNum(+x.k, 1) : 1, o: [okNum(+o[0], 0), okNum(+o[1], 0)], p };
  }
  function okView(v) { return v && isFinite(+v.cx) && isFinite(+v.cy) && +v.z > 0 ? { cx: +v.cx, cy: +v.cy, z: clampZ(+v.z) } : null; }
  /* 读进来的一份：新格式整理一下；旧格式（多页）迁移。返回 [doc, 是不是迁移来的] */
  function fix(doc) {
    if (!doc || typeof doc !== 'object') return [blank(), false];
    if (doc.v === 2 && Array.isArray(doc.s)) return [{ v: 2, t: okNum(doc.t, 0), view: okView(doc.view), s: doc.s.map(normStroke).filter(Boolean), pages: [] }, false];
    if (!Array.isArray(doc.pages)) return [blank(), false];
    const out = blank(); out.t = okNum(doc.t, 0); let y = 0, ycur = 0;
    const cur = Math.max(0, Math.min(doc.pages.length - 1, doc.cur | 0));
    doc.pages.forEach((pg, i) => {
      if (!pg || !Array.isArray(pg.s)) return;
      if (i === cur) ycur = y;
      pg.s.forEach((st) => { const n = normStroke(st && { c: st.c, w: st.w, e: st.e, k: 1, o: [0, y], p: st.p }); if (n) out.s.push(n); });
      y += (+pg.h > 0 ? +pg.h : innerHeight) + GAP;
    });
    if (ycur > 0) out.view = { cx: innerWidth / 2, cy: ycur + innerHeight / 2, z: 1 };   // 旧的“当前页”不是第一页：取景窗放到那一页的左上角
    return [out, true];
  }
  function applyDocView() {
    const v = D.doc && D.doc.view; D.W = innerWidth; D.H = innerHeight;
    if (!v) { V.x = 0; V.y = 0; V.z = 1; } else { V.z = v.z; V.x = D.W / 2 - v.cx * v.z; V.y = D.H / 2 - v.cy * v.z; }
    paintZoom();
  }
  async function load(id) {
    const tok = ++D.tok;
    unsure(); D.clears = [];
    /* 先放一张空的占位稿，等电脑那份回来（真机走局域网可能要好几百毫秒）。占位期间用户做的事（挪纸、清空、写字）回来后不许被盖掉 */
    const ph = blank(); ph.ph = true;
    D.id = id; D.doc = ph; D.hist = []; applyDocView(); paintUndo();
    render();   // v22：换纸：画布上一张纸的样子当场擦掉（占位稿是空的），不等电脑那份回来
    const v0 = { x: V.x, y: V.y, z: V.z };
    if (NI()) sync(true);   // 原生笔迹：换题立刻告诉 App，之后写的字记到新题
    const local = stored(LKEY + id, null);
    let srv = null;
    if (D.server !== false) {
      try {
        const r = await fetch('draft?id=' + encodeURIComponent(id) + '&t=' + Date.now());
        if (r.status === 404) D.server = false; else if (r.ok) { D.server = true; srv = (await r.json()).doc || null; }
      } catch (e) {}
    }
    if (tok !== D.tok) return;
    const pick = local && local.doc && (!srv || (local.doc.t || 0) > (srv.t || 0)) ? local.doc : srv;
    const [doc, mig] = fix(pick ? JSON.parse(JSON.stringify(pick)) : null);
    if (ph.cleared) {   // 加载中已经清空过：回来的旧稿算在那次清空里一起清掉（撤销那次清空时一起回来）
      const rec = NI() ? D.clears.find((c) => c.ph === ph) : D.hist.find((h) => h.k === 'clear' && h.ph === ph);
      if (rec) rec.s = doc.s.concat(rec.s);
      doc.s = [];
    }
    doc.s = doc.s.concat(ph.s);   // 加载中写的（网页自己画的时候）接在后面
    const moved = V.x !== v0.x || V.y !== v0.y || V.z !== v0.z;
    D.doc = doc; bbs = new WeakMap();   // D.hist 保留：加载中的写字、清空照样能撤销
    D.dirty = !!(pick && ((pick === (local && local.doc) && D.server) || mig)) || ph.s.length > 0 || !!ph.cleared;   // 本机那份更新 / 迁移 / 加载中改过：待会儿存
    D.migrated = mig ? { from: id, strokes: doc.s.length } : null;
    if (NI() && ((pick && pick === (local && local.doc)) || ph.cleared)) putV2();   // App 里：本机那份更新、或加载中清空过：写回电脑
    /* 加载中取景窗动过（自己挪了纸，或 App 已经按它存的取景窗摆好并告诉了这里）：不按旧稿再摆一次；没动过才用旧稿存的取景窗（App 没存过时它跟着用） */
    if (moved) { if (!NI()) setView(V.x, V.y, V.z, true); } else applyDocView();
    paintUndo(); if (D.dirty) later();
  }
  /* App 里写回旧稿（只有清空 / 撤销清空时）：按先后排队一个一个写；写不上（离线、电脑没开）先存本机，下次打开这道题时本机那份更新就补传 */
  let v2q = Promise.resolve();
  const memPend = new Map();   // 本机存不下（localStorage 满了 / 不让存）的待传旧稿，留在内存里补传
  function postV2(id, doc) {
    return fetch('draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, doc }) })
      .then((r) => {
        if (!r.ok) return;
        const l = stored(LKEY + id, null); if (l && l.doc && l.doc.t === doc.t) try { localStorage.removeItem(LKEY + id); } catch (e) {}
        const m = memPend.get(id); if (m && m.t === doc.t) memPend.delete(id);
      })
      .catch(() => {});
  }
  function putV2() {
    if (!D.doc || !D.id) return;
    const id = D.id, doc = JSON.parse(JSON.stringify(D.doc)); doc.t = Date.now(); delete doc.ph; delete doc.cleared;
    if (!store(LKEY + id, { doc, pend: 1 })) memPend.set(id, doc);   // 先存本机：电脑那头没写成也不会回来；本机也存不下就记在内存里
    else memPend.delete(id);
    v2q = v2q.then(() => postV2(id, doc));
  }
  /* App 告诉"连上电脑了 / 回到前台了"时：把所有待传的旧稿按时间先后补传。先取电脑那份对时间，电脑那份更新（别处改过）就不传、丢掉本机的 */
  function retryPending() {
    if (!NI()) return;
    const items = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i); if (!k || k.indexOf(LKEY) !== 0) continue;
        const v = stored(k, null); if (v && v.pend && v.doc) items.push({ id: k.slice(LKEY.length), doc: v.doc });
      }
    } catch (e) {}
    memPend.forEach((doc, id) => { if (!items.some((x) => x.id === id)) items.push({ id, doc }); });
    items.sort((a, b) => (a.doc.t || 0) - (b.doc.t || 0));
    items.forEach(({ id, doc }) => {
      v2q = v2q.then(() => fetch('draft?id=' + encodeURIComponent(id) + '&t=' + Date.now()).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((j) => {
          if (j === null) return;   // 还是连不上：留着下次
          const srv = j && j.doc;
          if (srv && (srv.t || 0) >= (doc.t || 0)) { try { localStorage.removeItem(LKEY + id); } catch (e) {} memPend.delete(id); return; }
          return postV2(id, doc);
        }));
    });
  }
  function later(ms) { clearTimeout(D.saveT); D.saveT = setTimeout(flush, ms || 1200); }
  function keepLocal(id, doc) { if (!store(LKEY + id, { doc })) return; if (!D.warned && B() && B().api) { D.warned = true; B().api.toast(U('ui.draft.local')); } }
  const SENT = new Map();   // v17：flush 发出去还没回来的 {doc, p}，按纸的键
  function flush(leaving) {
    clearTimeout(D.saveT);
    if (NI()) { D.dirty = false; D.vdirty = false; return; }   // 原生笔迹：旧的 <题号>.json 只读，不再写（新字和取景窗由 App 存）
    if (!(D.dirty || D.vdirty) || !D.doc || !D.id) return;
    const id = D.id, doc = D.doc; doc.t = Date.now(); D.dirty = false; D.vdirty = false;
    slNote(id, doc);   // v20：本子里这一页有没有字跟着改
    const body = JSON.stringify({ id, doc });
    if (D.server === false) { keepLocal(id, doc); return; }
    if (leaving) { store(LKEY + id, { doc }); try { fetch('draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < 60000 }); } catch (e) {} return; }   // 离开页面：本机先存一份，电脑上的下次打开对时间取新的
    const sent = { doc: JSON.parse(body).doc };
    sent.p = fetch('draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then((r) => {
      if (r.ok) { try { localStorage.removeItem(LKEY + id); } catch (e) {} D.server = true; return; }
      if (r.status === 404) D.server = false;
      keepLocal(id, doc);
    }).catch(() => keepLocal(id, doc)).finally(() => { if (SENT.get(id) === sent) SENT.delete(id); });
    SENT.set(id, sent);   // v17：还没落地的这一份（readDoc 先等它）
  }
  addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });

  /* ---------- 取景窗 ---------- */
  /* 设取景窗；记进这道题的草稿（屏幕中心对着的纸面点 + 缩放），只挪了取景窗的 4 秒后存 */
  function setView(x, y, z, quiet) {
    V.x = x; V.y = y; V.z = z; paintZoom();
    if (!D.doc) return;
    const W = innerWidth, H = innerHeight;
    D.doc.view = Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6 && Math.abs(z - 1) < 1e-9 && W === D.W && H === D.H ? null
      : { cx: Math.round((W / 2 - x) / z * 100) / 100, cy: Math.round((H / 2 - y) / z * 100) / 100, z: +z.toPrecision(6) };
    if (!quiet || D.doc.s.length) { D.vdirty = true; if (!D.dirty) later(4000); }
  }
  /* 渲染出来的那张位图对应的取景窗（D.xf）和现在的取景窗不一样时，用 CSS 变换把位图挪过去（手势中途、飞回去的路上） */
  function paintXf() {
    const R = D.xf; if (!R) { cv.style.transform = ''; return; }
    const s = V.z / R.z, tx = V.x - R.x * s, ty = V.y - R.y * s;
    cv.style.transform = `matrix(${s},0,0,${s},${tx},${ty})`;
  }
  let raf = 0, stallT = 0;
  function frame() {   // 取景窗变了以后的一帧
    raf = 0;
    if (D.rms < 8) { render(); return; }
    if (!D.xf) D.xf = { x: D.rv.x, y: D.rv.y, z: D.rv.z };
    paintXf();
    clearTimeout(stallT); stallT = setTimeout(() => { if (G || fly || NI()) render(); }, 120);   // 手停住了：矢量重画一次
  }
  const want = () => { if (!raf) raf = requestAnimationFrame(frame); };
  /* 点缩放比例：回到 100%，并回到有笔迹的地方 */
  function homeView(nat) {
    const W = innerWidth, H = innerHeight, s = D.doc ? D.doc.s.filter((x) => !x.e) : [];
    const boxes = s.map(bbox); if (nat && NV.bounds) boxes.push(NV.bounds);   // App 里：新笔迹整体算一块（也当"最后写的"）
    if (!boxes.length) return nat ? null : { x: 0, y: 0, z: 1 };   // App 里一笔都没有：交给 App 以屏幕中心回到 100%
    let any = false, a = [Infinity, Infinity, -Infinity, -Infinity];
    boxes.forEach((b) => { if (b[2] > 0 && b[0] < W && b[3] > 0 && b[1] < H) any = true; a = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; });
    if (any) return { x: 0, y: 0, z: 1 };
    let c;
    if (a[2] - a[0] <= W * 0.9 && a[3] - a[1] <= H * 0.9) c = [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2];
    else { const b = boxes[boxes.length - 1]; c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
    return { x: Math.round(W / 2 - c[0]), y: Math.round(H / 2 - c[1]), z: 1 };
  }
  let fly = 0;
  function flyTo(to) {
    cancelAnimationFrame(fly); fly = 0;
    const ms = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--m-big')) || 0;
    const W = innerWidth, H = innerHeight, z0 = V.z, c0 = [(W / 2 - V.x) / V.z, (H / 2 - V.y) / V.z], c1 = [(W / 2 - to.x) / to.z, (H / 2 - to.y) / to.z];
    if (!ms || !D.open) { setView(to.x, to.y, to.z); render(); return; }
    const t0 = performance.now();
    const step = (now) => {
      const u = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - u, 3);
      const z = z0 * Math.pow(to.z / z0, e), cx = c0[0] + (c1[0] - c0[0]) * e, cy = c0[1] + (c1[1] - c0[1]) * e;
      if (u >= 1) { fly = 0; setView(to.x, to.y, to.z); render(); return; }
      setView(W / 2 - cx * z, H / 2 - cy * z, z); frame(); fly = requestAnimationFrame(step);
    };
    fly = requestAnimationFrame(step);
  }

  /* ---------- 画 ---------- */
  let bbs = new WeakMap();
  function bbox(st) {   // 纸面坐标的包围盒（含半个线宽）
    let b = bbs.get(st); if (b) return b;
    const p = st.p, k = st.k; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const pad = st.w * 1.37 / 2 + 1;
    b = [st.o[0] + (x0 - pad) * k, st.o[1] + (y0 - pad) * k, st.o[0] + (x1 + pad) * k, st.o[1] + (y1 + pad) * k];
    bbs.set(st, b); return b;
  }
  function size() {
    const r = dpr(), W = innerWidth, H = innerHeight;
    if (cv.width !== Math.round(W * r) || cv.height !== Math.round(H * r)) { cv.width = Math.round(W * r); cv.height = Math.round(H * r); }
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
  }
  const widthAt = (st, pr) => (st.e ? st.w : st.w * (0.42 + 0.95 * pr));
  /* 画到哪：g = {c: 画布的 2d 上下文, x, y, z: 取景窗, r: 设备像素比, pal: 颜色表}；不给就是屏幕上这张（导出成图时给离屏的那张） */
  const LIVE = () => ({ c: ctx, x: V.x, y: V.y, z: V.z, r: dpr(), pal: PAL[theme()] });
  function style(st, g) {
    const c = g ? g.c : ctx, pal = g ? g.pal : PAL[theme()];
    c.globalCompositeOperation = st.e ? 'destination-out' : 'source-over';
    c.strokeStyle = c.fillStyle = st.e ? '#000' : pal[st.c] || pal.ink;
    c.lineCap = 'round'; c.lineJoin = 'round';
  }
  /* 一笔的坐标系：笔里的点（相对起点的屏幕像素）→ 设备像素 */
  function setST(st, s, g) { g = g || LIVE(); const r = g.r; g.c.setTransform(r * s, 0, 0, r * s, r * (g.x + st.o[0] * g.z), r * (g.y + st.o[1] * g.z)); }
  /* 正在写的这一笔：第 i 个点到了，画从上一段中点到这一段中点的二次曲线（控制点是第 i-1 个点），粗细取控制点的压感 */
  function seg(st, i) {
    const p = st.p, n = p.length / 3; if (i < 1 || i >= n) return;
    const x0 = i === 1 ? p[0] : (p[(i - 2) * 3] + p[(i - 1) * 3]) / 2, y0 = i === 1 ? p[1] : (p[(i - 2) * 3 + 1] + p[(i - 1) * 3 + 1]) / 2;
    const cx = p[(i - 1) * 3], cy = p[(i - 1) * 3 + 1], x1 = (cx + p[i * 3]) / 2, y1 = (cy + p[i * 3 + 1]) / 2;
    ctx.lineWidth = widthAt(st, p[(i - 1) * 3 + 2]);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1); ctx.stroke();
  }
  function tail(st) {
    const p = st.p, n = p.length / 3;
    if (n === 1) { ctx.beginPath(); ctx.arc(p[0], p[1], widthAt(st, p[2]) / 2, 0, Math.PI * 2); ctx.fill(); return; }
    const k = (n - 1) * 3, x0 = n === 2 ? p[0] : (p[k - 3] + p[k]) / 2, y0 = n === 2 ? p[1] : (p[k - 2] + p[k + 1]) / 2;
    ctx.lineWidth = widthAt(st, p[k + 2]); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(p[k], p[k + 1]); ctx.stroke();
  }
  /* 整笔重画：屏幕上不到 0.7 像素的相邻点跳过；粗细按 7% 一档取整，同一档的连续几段并成一条路径一次画；太细的笔画至少 0.4 像素宽 */
  const LQ = 0.07;
  function drawAll(st, g) {
    g = g || LIVE(); const C = g.c;
    const p = st.p, n = p.length / 3, s = g.z * st.k;
    setST(st, s, g); style(st, g);
    const minW = st.e ? 0 : 0.4 / s, step = 0.7 / s, q = (w) => { const ws = Math.max(w * s, 0.01); return Math.exp(Math.round(Math.log(ws) / LQ) * LQ) / s; };
    if (n === 1) { C.beginPath(); C.arc(p[0], p[1], Math.max(minW, widthAt(st, p[2])) / 2, 0, Math.PI * 2); C.fill(); return; }
    const ix = [0]; let lx = p[0], ly = p[1];
    for (let i = 1; i < n - 1; i++) { const x = p[i * 3], y = p[i * 3 + 1]; if (Math.abs(x - lx) + Math.abs(y - ly) >= step) { ix.push(i); lx = x; ly = y; } }
    ix.push(n - 1);
    const m = ix.length; let cw = -1;
    if (m === 2) { C.lineWidth = Math.max(minW, widthAt(st, p[2])); C.beginPath(); C.moveTo(p[0], p[1]); C.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]); C.stroke(); return; }
    const X = (j) => p[ix[j] * 3], Y = (j) => p[ix[j] * 3 + 1], P = (j) => p[ix[j] * 3 + 2];
    for (let j = 1; j < m; j++) {
      const x0 = j === 1 ? X(0) : (X(j - 2) + X(j - 1)) / 2, y0 = j === 1 ? Y(0) : (Y(j - 2) + Y(j - 1)) / 2;
      const cx = X(j - 1), cy = Y(j - 1), x1 = (cx + X(j)) / 2, y1 = (cy + Y(j)) / 2;
      const w = q(Math.max(minW, widthAt(st, P(j - 1))));
      if (w !== cw) { if (cw > 0) C.stroke(); C.lineWidth = w; C.beginPath(); C.moveTo(x0, y0); cw = w; }
      C.quadraticCurveTo(cx, cy, x1, y1);
    }
    const xl = X(m - 1), yl = Y(m - 1), w = q(Math.max(minW, widthAt(st, P(m - 1))));
    if (w !== cw) { C.stroke(); C.lineWidth = w; C.beginPath(); C.moveTo((X(m - 2) + xl) / 2, (Y(m - 2) + yl) / 2); }
    C.lineTo(xl, yl); C.stroke();
  }
  function visible(st, W, H) {
    const b = bbox(st), z = V.z;
    return b[2] * z + V.x > 0 && b[0] * z + V.x < W && b[3] * z + V.y > 0 && b[1] * z + V.y < H;
  }
  function render() {
    if (!D.open || !D.doc) return;
    const t0 = performance.now();
    size(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    const W = innerWidth, H = innerHeight, g = LIVE(); let n = 0;
    for (const st of D.doc.s) if (visible(st, W, H)) { drawAll(st, g); n++; }
    if (D.cur && D.cur.st && D.cur.st.p.length && !D.doc.s.includes(D.cur.st)) drawAll(D.cur.st, g);
    ctx.globalCompositeOperation = 'source-over'; ctx.setTransform(1, 0, 0, 1, 0, 0);
    D.xf = null; D.rv = { x: V.x, y: V.y, z: V.z }; cv.style.transform = '';
    D.rms = performance.now() - t0; D.stats.renders++; D.stats.drawn = n;
    paintUndo();
  }
  new MutationObserver(() => { paintTool(); render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  /* ---------- 笔和手 ---------- */
  const ABOVE = ['#fbp', '#drawer', '#sheet', '#weak', '#akPg', '#akHere', '#exMark', '#exSnap', '#exSure', NI() ? '#exSol:not(.ink)' : '#exSol'];   // v19：App 里成绩单点开的看图层（.ink）上面能开草稿纸
  function above(t) {
    if (!t || !t.closest) return false;
    if (t.closest('#dtool, #draftBtn, .toast')) return true;
    return ABOVE.some((k) => { const el = t.closest(k); return !!el && el.classList.contains('on'); });
  }
  const penBusy = () => (D.cur && D.cur.pen) || performance.now() - D.lastPen < PALM_MS;
  const wants = (e) => D.open && D.doc && !above(e.target) && (e.pointerType === 'pen' || (ui.finger && (e.pointerType === 'touch' || e.pointerType === 'mouse')));
  const eat = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  /* 手指的 pointer：F = 落在纸上（不在上面那几层）、还按着的手指（穿透给下面的，或手指也能画时正在画的）；SW = 吞掉的（掌根、双指手势里的），一直吞到它抬起 */
  const F = new Map(), SW = new Set(); let synth = false;
  function swallowFingers() {   // 双指手势开始：下面已经收到 pointerdown 的手指发一个 pointercancel，让它们的手势作废，之后吞掉
    F.forEach((r, id) => {
      SW.add(id);
      if (r.pass) { synth = true; try { r.t.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id, pointerType: 'touch', isPrimary: !!r.primary, bubbles: true, clientX: r.x, clientY: r.y })); } catch (e) {} synth = false; }
    });
    F.clear();
    if (D.cur && !D.cur.pen) { D.cur = null; render(); }   // 手指也能画：第一根手指刚画的那一笔作废
    D.lastDraw = performance.now();
  }
  function pt(e, c) { const pr = e.pointerType === 'pen' ? (e.pressure > 0 ? e.pressure : 0.5) : 0.5; c.st.p.push(rd(e.clientX - c.sx), rd(e.clientY - c.sy), Math.round(pr * 100) / 100); }
  addEventListener('pointerdown', (e) => {
    if (!D.open || NI()) return;   // 原生笔迹：触摸全是 App 的画布在收，这里什么都不拦
    if (e.pointerType === 'touch') {
      if (above(e.target)) return;
      if (G || SW.has(e.pointerId)) { eat(e); SW.add(e.pointerId); return; }
      if (penBusy()) { eat(e); SW.add(e.pointerId); return; }   // 掌根
      if (F.size || T2.size >= 2) { eat(e); SW.add(e.pointerId); swallowFingers(); claim = true; return; }   // 第二根手指：双指手势
      F.set(e.pointerId, { t: e.target, pass: !ui.finger, primary: e.isPrimary, x: e.clientX, y: e.clientY });
      if (!ui.finger) return;   // 单指穿透给下面
    }
    if (!wants(e)) return;
    eat(e); closePops();
    if (G && e.pointerType === 'pen') stopGesture();   // 双指正在挪，笔落下：手势就地停住
    if (D.cur) end(D.cur.e || e);
    if (D.xf || raf || fly) { cancelAnimationFrame(fly); fly = 0; cancelAnimationFrame(raf); raf = 0; render(); }
    const erase = ui.tool === 'eraser' || (e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32)));
    const sx = e.clientX, sy = e.clientY;
    const st = { c: ui.color, w: erase ? ERASE_W : PEN_W, e: erase ? 1 : 0, k: +(1 / V.z).toPrecision(6), o: [r3((sx - V.x) / V.z), r3((sy - V.y) / V.z)], p: [] };
    D.cur = { id: e.pointerId, st, sx, sy, pen: e.pointerType === 'pen', e };
    pt(e, D.cur); setST(st, 1); style(st);
    if (e.pointerType === 'pen') D.lastPen = performance.now();
  }, true);
  addEventListener('pointermove', (e) => {
    if (NI()) return;
    if (SW.has(e.pointerId)) { eat(e); return; }
    if (!D.cur || e.pointerId !== D.cur.id) { const r = F.get(e.pointerId); if (r) { r.x = e.clientX; r.y = e.clientY; } return; }
    eat(e);
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : []; const c = D.cur, st = c.st;
    const r = dpr(); ctx.setTransform(r, 0, 0, r, r * c.sx, r * c.sy); style(st);
    (evs.length ? evs : [e]).forEach((x) => { pt(x, c); seg(st, st.p.length / 3 - 1); });
    if (e.pointerType === 'pen') D.lastPen = performance.now();
  }, true);
  function end(e) {
    const c = D.cur; D.cur = null; if (!c) return;
    const st = c.st, r = dpr(); ctx.setTransform(r, 0, 0, r, r * c.sx, r * c.sy); style(st); tail(st); ctx.globalCompositeOperation = 'source-over';
    D.doc.s.push(st); D.hist.push({ k: 'add' });
    D.dirty = true; D.lastDraw = performance.now(); if (c.pen) D.lastPen = performance.now();
    if (!st.e) noteWrite(D.id);   // v20：这一页刚写过
    paintUndo(); later();
  }
  const up = (e) => {
    if (synth || NI()) return;
    if (SW.has(e.pointerId)) { eat(e); SW.delete(e.pointerId); return; }
    F.delete(e.pointerId);
    if (!D.cur || e.pointerId !== D.cur.id) return; eat(e); end(e);
  };
  addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  /* 画完、双指挪完那一下浏览器照样会补一个 click 给下面的东西（选项、题干），吞掉 */
  addEventListener('click', (e) => { if (D.open && !NI() && performance.now() - D.lastDraw < 450 && !above(e.target)) eat(e); }, true);

  /* ---------- 双指：移动、缩放取景窗（touch 事件算，pointer 那边只管吞） ---------- */
  /* T2 = 落在纸上的手指（不在上面那几层、不是掌根、不是笔）；G = 正在进行的双指手势 */
  const T2 = new Map(), PALM = new Set(); let G = null, claim = false;
  const finger = (t) => t.touchType !== 'stylus';
  function anchor() {   // 手指的集合变了：按现在的位置重新定锚点
    const pts = [...G.t.values()]; if (!pts.length) return;
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    G.c = [cx, cy]; G.d = pts.length > 1 ? pts.reduce((a, p) => a + Math.hypot(p.x - cx, p.y - cy), 0) / pts.length : 0;
    G.z0 = V.z; G.P = [(cx - V.x) / V.z, (cy - V.y) / V.z];
  }
  function startGesture() {
    if (G) return;
    cancelAnimationFrame(fly); fly = 0;
    G = { t: new Map(T2), dead: false }; swallowFingers(); claim = false; anchor();
  }
  function moveGesture() {
    if (!G || G.dead) return;
    const pts = [...G.t.values()]; if (!pts.length) return;
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    let z = G.z0;
    if (G.d > 8 && pts.length > 1) { const d = pts.reduce((a, p) => a + Math.hypot(p.x - cx, p.y - cy), 0) / pts.length; z = clampZ(G.z0 * d / G.d); }
    setView(cx - G.P[0] * z, cy - G.P[1] * z, z); want();
  }
  function stopGesture() { if (!G) return; G.dead = true; if (D.xf) render(); }
  function endGesture() { G = null; D.lastDraw = performance.now(); clearTimeout(stallT); cancelAnimationFrame(raf); raf = 0; if (D.open) render(); }
  function endTouchAll() { T2.clear(); PALM.clear(); F.clear(); SW.clear(); if (G) endGesture(); claim = false; }
  addEventListener('touchstart', (e) => {
    if (!D.open || NI()) return;
    for (const t of e.changedTouches) {
      if (!finger(t)) continue;
      if (above(t.target)) continue;
      if (penBusy()) { PALM.add(t.identifier); continue; }
      const p = { x: t.clientX, y: t.clientY };
      T2.set(t.identifier, p); if (G) { if (!G.dead) G.t.set(t.identifier, p); }
    }
    if (G) { if (!G.dead) anchor(); e.preventDefault(); return; }
    if (T2.size >= 2 || (claim && T2.size)) { startGesture(); e.preventDefault(); }
  }, { capture: true, passive: false });
  addEventListener('touchmove', (e) => {
    if (!D.open || NI()) return;
    let mine = false;
    for (const t of e.changedTouches) { const p = T2.get(t.identifier); if (p) { p.x = t.clientX; p.y = t.clientY; mine = true; } }
    if (G) { e.preventDefault(); if (mine) moveGesture(); return; }
    const fingers = [...e.touches].filter((t) => finger(t) && !above(t.target)).length;
    if (fingers >= 2 || D.cur || [...e.changedTouches].some((t) => !finger(t) && !above(t.target)) || [...e.changedTouches].some((t) => PALM.has(t.identifier))) e.preventDefault();   // 双指不让整页缩放；笔不让下面滚动；掌根不滚
  }, { capture: true, passive: false });
  const tend = (e) => {
    if (NI()) return;
    let changed = false;
    if (G && !G.dead) { let mv = false; for (const t of e.changedTouches) { const p = G.t.get(t.identifier); if (p && (p.x !== t.clientX || p.y !== t.clientY)) { p.x = t.clientX; p.y = t.clientY; mv = true; } } if (mv) moveGesture(); }   // 抬手那一下的位置也算上（最后一次 touchmove 可能还没送到）
    for (const t of e.changedTouches) { PALM.delete(t.identifier); if (T2.delete(t.identifier)) changed = true; if (G && G.t.delete(t.identifier)) changed = true; }
    if (!T2.size) claim = false;
    if (!G) return;
    e.preventDefault();
    if (!G.t.size && !T2.size) endGesture(); else if (changed && !G.dead) anchor();
  };
  addEventListener('touchend', tend, { capture: true, passive: false }); addEventListener('touchcancel', tend, { capture: true, passive: false });
  /* Safari 上 Pencil 拖动会滚动下面能滚的地方（讲稿、题干）并打断这一笔：笔落在纸上时把它的 touch 默认动作拦掉；手指照常滚 */
  addEventListener('touchstart', (e) => { if (D.open && !NI() && [...e.changedTouches].some((t) => t.touchType === 'stylus') && !above(e.target)) e.preventDefault(); }, { capture: true, passive: false });
  /* Safari 自己的双指缩放手势（gesture* 事件）：草稿纸开着时整页不许缩放 */
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => addEventListener(n, (e) => { if (D.open && !NI() && !above(e.target)) e.preventDefault(); }, { capture: true, passive: false }));

  /* ---------- 工具条 ---------- */
  let sureT = 0;
  let sureAt = 0;
  const unsure = () => { clearTimeout(sureT); const c = T('clear'); if (c.classList.contains('sure')) { c.classList.remove('sure'); tool.querySelector('.dsure').classList.remove('on'); labels(); sync(); } };
  function closePops() { const had = tool.querySelector('.dpop.on'); tool.querySelectorAll('.dpop.on').forEach((p) => p.classList.remove('on')); unsure(); if (had) sync(); }
  function pop(name, anchorEl) {
    const p = tool.querySelector(`.dpop[data-p="${name}"]`), was = p.classList.contains('on');
    if (name !== 'sure') closePops(); if (was) return;
    p.style.top = Math.max(0, anchorEl.offsetTop + anchorEl.offsetHeight / 2 - 26) + 'px'; p.classList.add('on');
    const r = p.getBoundingClientRect(); if (r.bottom > innerHeight - 8) p.style.top = (parseFloat(p.style.top) - (r.bottom - innerHeight + 8)) + 'px';
    sync();   // 弹层一开就告诉 App 让出这块，不等 400 毫秒的轮询（不然这段时间里点色块会点到纸上）
  }
  /* 按下和抬起在同一个按钮上就算点了一下，抬起时立刻生效。手指 / 笔点的：touchend 上 preventDefault，浏览器就不再补一个 click
     （补来的 click 会晚一两秒，那时小弹层可能已经收了，click 会落到下面的页面上；也会把开关再拨回去）。
     鼠标、键盘这种没有触摸的点击照旧走 click（pointerup 生效过的那一下不再算）。 */
  let downEl = null, downAt = 0, upDone = false;
  /* 诊断（App 里）：这一下在工具条上的各个事件：事件自带的时间戳（换成墙上时间）和处理函数实际执行的时刻，随 tap 消息发给 App */
  let evs = [];
  const wallOf = (e) => Math.round(performance.timeOrigin + e.timeStamp);
  ['touchstart', 'pointerdown', 'touchend', 'pointerup', 'click'].forEach((n) => tool.addEventListener(n, (e) => {
    const lk = evs.length ? evs[evs.length - 1].slice(0, 2) : '';
    if ((n === 'touchstart' || n === 'pointerdown') && lk !== 'ts' && lk !== 'pd') evs = [];   // 一下新的按下：不管 touchstart 和 pointerdown 谁先到
    evs.push((n === 'touchstart' ? 'ts' : n === 'pointerdown' ? 'pd' : n === 'touchend' ? 'te' : n === 'pointerup' ? 'pu' : 'cl') + ':' + wallOf(e) + '/' + Date.now() + '@' + Math.round(e.clientX || (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : 0)));
    window.__b2evs = evs;
  }, { capture: true, passive: true }));
  const btnOf = (t) => (t && t.closest ? t.closest('[data-c], [data-a]') : null);
  let touchPending = 0;   // 手指 / 笔在工具条上按下过：浏览器随后在按下点补的那一个 click 不算（实测 touchend 拦不住它）
  /* 触摸被系统收走（来通知、系统手势、切到别的 App）：这一下按下作废，不留"按着"的状态，下一下照常一次生效 */
  tool.addEventListener('pointercancel', () => { downEl = null; touchPending = 0; }, true);
  tool.addEventListener('pointerdown', (e) => { downEl = btnOf(e.target); downAt = Date.now(); upDone = 0; if (e.pointerType !== 'mouse') touchPending = performance.now(); }, true);
  tool.addEventListener('pointerup', (e) => {
    const el = btnOf(e.target);   // 触摸有隐式捕获：手指滑出去以后 target 还是按下的那颗按钮，所以要看抬起点
    if (!el || el !== downEl || el.dataset.a === 'grip' || el.dataset.a === 'alpha') { downEl = null; return; }
    downEl = null;
    const r = el.getBoundingClientRect(), m = 14;
    if (e.clientX < r.left - m || e.clientX > r.right + m || e.clientY < r.top - m || e.clientY > r.bottom + m) return;   // 滑出按钮再松手：不算
    if (e.pointerType === 'mouse') upDone = performance.now();   // 鼠标：紧跟着来的 click 不再算第二次（触摸的 click 在 touchend 上已经拦掉）
    else touchPending = 0;   // 手指 / 笔：touchstart 已拦掉浏览器补的 click，没有 click 来消费它，这里清掉，不留"按着"的状态
    act(e);
  });
  /* 在工具条上按下的手指 / 笔（包括拖手柄、拖透明度）抬起时都不要浏览器补 click：拖手柄松手时手指往往已经在工具条外面，
     补来的 click 会落到下面的页面上（模拟器里实测打开了原卷浮层） */
  tool.addEventListener('touchend', (e) => { e.preventDefault(); }, { passive: false });
  /* 根上拦：在工具条上按下的触摸，touchstart 就 preventDefault，浏览器从一开始就不会为这一下合成 click
     （实测 touchend 上拦不住：拖手柄后浏览器过了约 1 秒还在按下点补了一个 click，r18 日志 toolClk=1065ms@0px）。按钮照样在 pointerup 时生效。 */
  tool.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
  /* 兜底：在工具条上按着、以及抬起后 1.5 秒内，落在工具条外面的 click 一律不算（模拟器里实测：拖手柄后浏览器仍在按下的那一点补了一个 click，
     工具条已经挪走了，click 落到下面的原卷图上把原卷浮层打开了） */
  /* 只拦"在工具条上按下的那一下"补出来的 click：落点在按下点 30px 以内、抬起后 600 毫秒内；工具条外面一有新的按下，立刻不拦 */
  let toolTouch = false, toolUpAt = -1e9, toolDownXY = [0, 0];
  tool.addEventListener('pointerdown', (e) => { toolTouch = true; toolDownXY = [e.clientX, e.clientY]; }, true);
  ['pointerup', 'pointercancel'].forEach((n) => addEventListener(n, () => { if (toolTouch) { toolTouch = false; toolUpAt = performance.now(); } }, true));
  addEventListener('pointerdown', (e) => { if (!(e.target.closest && e.target.closest('#dtool'))) { toolTouch = false; toolUpAt = -1e9; } }, true);
  document.addEventListener('click', (e) => {
    if (NI()) { const L = window.__b2toolclk = window.__b2toolclk || []; L.push(Math.round(performance.now() - toolUpAt) + 'ms@' + Math.round(Math.hypot(e.clientX - toolDownXY[0], e.clientY - toolDownXY[1])) + 'px'); if (L.length > 8) L.shift(); }   // 诊断：这个 click 离工具条抬起多久、离按下点多远
    if (!(toolTouch || performance.now() - toolUpAt < 600)) return;
    if (e.target.closest && e.target.closest('#dtool')) return;
    if (Math.hypot(e.clientX - toolDownXY[0], e.clientY - toolDownXY[1]) > 30) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  /* 清空确认气泡：触摸落在它上面不传到下面的页面、也不清空 */
  { const su = tool.querySelector('.dsure'); ['pointerdown', 'pointerup', 'click', 'touchstart'].forEach((n) => su.addEventListener(n, (e) => { e.stopPropagation(); if (n !== 'touchstart' && n !== 'pointerdown') e.preventDefault(); })); }
  tool.addEventListener('click', (e) => {
    /* 键盘（回车 / 空格）、读屏点的 click：detail 是 0，一律照常生效，不被下面两条吃掉 */
    if (e.detail === 0) { act(e); return; }
    if (touchPending && performance.now() - touchPending < 2500) { touchPending = 0; return; }   // 触摸补来的：只吃这一个
    touchPending = 0;
    if (upDone && performance.now() - upDone < 600) { upDone = 0; return; }   // 鼠标：pointerup 已经生效过的那一下
    upDone = 0; act(e);
  });
  function act(e) {
    const c = e.target.closest('[data-c]');
    if (c) { if (NI()) tell({ k: 'tap', a: 'c-' + c.dataset.c, t: Date.now(), d: downAt, ev: evs.slice() }); ui.color = c.dataset.c; ui.tool = 'pen'; saveUI(); paintTool(); closePops(); return; }
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
    const a = b.dataset.a, doc = D.doc;
    if (NI()) tell({ k: 'tap', a, t: Date.now(), d: downAt, ev: evs.slice() });   // App 记诊断日志：这一下的事件时间线和 act() 执行时刻
    if (a !== 'clear') unsure();
    if (a === 'pen' || a === 'eraser') { ui.tool = a; saveUI(); paintTool(); closePops(); }
    else if (a === 'color' || a === 'more') pop(a, b);
    else if (a === 'undo') { closePops(); undo(); }
    else if (a === 'zoom') {
      closePops();
      if (NI()) { const v = homeView(true); if (v) tell({ k: 'zoomTo', x: v.x, y: v.y, z: v.z }); else tell({ k: 'zoom100' }); }   // App 里：取景窗由 App 定
      else if (doc) flyTo(homeView());
    }
    else if (a === 'clear') {
      if (!b.classList.contains('sure')) {   // 清空：第一次只变成确认态（红框 + 旁边一句），4 秒内再点才清
        closePops(); b.classList.add('sure'); sureAt = performance.now(); labels(); pop('sure', b); clearTimeout(sureT); sureT = setTimeout(unsure, 4000); return;
      }
      if (performance.now() - sureAt < 300) return;   // 刚进确认态 300 毫秒内的第二下（比如连点撤销点偏了）不算
      unsure(); closePops();
      if (NI()) {   // App 里：App 清它的新笔迹（登记一步撤销）；这里清垫底的旧笔迹并写回电脑。每次清空都记一份（没有旧稿就记空的），和 App 的撤销一一对应
        tell({ k: 'clear' }); noteClear(D.id);   // v20
        D.clears.push({ id: D.id, s: doc ? doc.s : [], ph: doc && doc.ph ? doc : null });
        if (doc && doc.ph) { doc.cleared = true; doc.s = []; render(); }   // 旧稿还没回来：记下"清空过"，回来时一起清、一起写回
        else if (doc && doc.s.length) { doc.s = []; putV2(); render(); }
      } else if (doc && doc.ph) { D.hist.push({ k: 'clear', s: doc.s, ph: doc }); doc.cleared = true; doc.s = []; render(); noteClear(D.id); }
      else if (doc && doc.s.length) { D.hist.push({ k: 'clear', s: doc.s }); doc.s = []; D.dirty = true; later(); render(); noteClear(D.id); }
    }
    else if (a === 'finger') { ui.finger = !ui.finger; saveUI(); paintTool(); }
    else if (a === 'pgPrev' || a === 'pgNext') { closePops(); flip(a === 'pgPrev' ? -1 : 1); }   // v20 翻页
    else if (a === 'pgAdd') { closePops(); addPage(); }
    else if (a === 'close') close();
  }
  function undo() {
    if (NI()) { tell({ k: 'undo' }); return; }
    const h = D.hist; if (!h.length || !D.doc) return;
    const x = h.pop(), doc = D.doc;
    if (x.k === 'add') doc.s.pop(); else if (x.k === 'clear') doc.s = x.s.concat(doc.s);
    D.dirty = true; later(); render();
  }
  /* 点工具条以外的地方：收起颜色、更多的小弹层，清空的确认也作废 */
  document.addEventListener('pointerdown', (e) => { if (!(e.target.closest && e.target.closest('#dtool'))) closePops(); }, true);
  /* 透明度：竖条，顶上 = 1（不透明的纸），底下 = 0（只剩笔迹） */
  (function slider() {
    const al = T('alpha'); let on = false;
    const setY = (y) => { const r = al.getBoundingClientRect(); ui.alpha = Math.round(Math.max(0, Math.min(1, 1 - (y - r.top - 8) / (r.height - 16))) * 100) / 100; paintTool(); };
    al.addEventListener('pointerdown', (e) => { on = true; al.setPointerCapture(e.pointerId); setY(e.clientY); e.preventDefault(); });
    al.addEventListener('pointermove', (e) => { if (on) setY(e.clientY); });
    const stop = () => { if (on) { on = false; saveUI(); } };
    al.addEventListener('pointerup', stop); al.addEventListener('pointercancel', stop);
  })();
  /* 把手：拖着走，松手贴最近的一边 */
  (function grip() {
    const g = T('grip'); let d = null;
    g.addEventListener('pointerdown', (e) => { const r = tool.getBoundingClientRect(); d = { dx: e.clientX - r.left, dy: e.clientY - r.top }; g.setPointerCapture(e.pointerId); tool.classList.add('moving'); closePops(); e.preventDefault(); });
    g.addEventListener('pointermove', (e) => { if (!d) return; tool.style.setProperty('--dx', (e.clientX - d.dx) + 'px'); tool.style.setProperty('--dy', (e.clientY - d.dy) + 'px'); });
    const stop = (e) => {
      if (!d) return; d = null; void tool.offsetWidth; tool.classList.remove('moving');   // 松手：从手指放下的地方滑到贴边（draft.css 的过渡）
      const r = tool.getBoundingClientRect(); ui.side = r.left + r.width / 2 < innerWidth / 2 ? 'l' : 'r'; ui.y = Math.max(0, Math.min(1, (r.top + r.height / 2) / innerHeight));
      saveUI(); layout();
    };
    g.addEventListener('pointerup', stop); g.addEventListener('pointercancel', stop);
  })();

  /* App 告诉的取景窗是屏幕坐标；键盘弹着时页面在屏幕上错开 visualViewport.offset，旧稿画在页面里要加回去 */
  let NAT = null;
  /* v22：App 读完一张空纸后推一下缩放再推回，逼 PencilKit 重画瓦片（规矩见头注释 v22）。
     RT：推出去还没收尾的那一次 {id, p0 推之前的落笔数, p1, v0 原来的取景窗, v1 推到的, seq 推时的 natSeq, st: 'wait' 等两帧 | 'out' 推出去了}，一次只有一个；
     natSeq：App 报取景窗（at）的次数；ZW：最近一次让 App 换取景窗（zoomTo，或换纸时 state 带的）的目标和那时的 natSeq，App 还没回过话时它现在的取景窗按这个算；
     GH：推回以后还可能晚到的"推过的取景窗"回报，晚到的不进网页的 V。推到的取景窗不进 V：工具条缩放数字不闪、什么记录里都不会存它 */
  const nudgeOn = () => { try { return localStorage.getItem('b2inkNudge') !== '0'; } catch (e) { return true; } };
  let rtT = 0, penSeq = 0, natSeq = 0, ZW = null, GH = null;
  const vEq = (a, b) => !!a && !!b && Math.abs(a.z - b.z) < 1e-6 && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
  const zoomTo = (v) => { ZW = { v, seq: natSeq }; tell({ k: 'zoomTo', x: v.x, y: v.y, z: v.z }); };
  /* App 现在的取景窗（App 的坐标，不含键盘错开）：发过话 App 还没回 → 按发的算；App 报的是推过的那个 → 按推之前的算；没报过 → 网页的 */
  function appView() {
    if (ZW && ZW.seq === natSeq) return ZW.v;
    if (NAT && GH && vEq(NAT, GH.v1)) return GH.v0;
    return NAT ? { x: NAT.x, y: NAT.y, z: NAT.z } : { x: V.x, y: V.y, z: V.z };
  }
  function retile(id) {
    if (RT) return;   // 上一次推出去还没收尾：不叠着推（它到点自己推回；换纸 / 收纸前先推回，见 rtEnd）
    const r = RT = { id, p0: penSeq, st: 'wait', ph: 0 };
    const go = () => {
      if (RT !== r) return;
      if (D.open && NV.id === id && D.doc && D.doc.ph && ++r.ph <= 20) { rtT = setTimeout(go, 50); return; }   // 电脑那份还没回来：等它（最多 1 秒），回来了才知道网页这层有没有旧稿
      /* 这两帧里：纸收了 / 换了、笔落下了、App 又报这张纸有笔迹（收纸开纸挨得太近时第 need 次报的还是读盘前的空画布）、网页这层有旧稿（v2 笔画）：不推 */
      if (!D.open || NV.id !== id || penSeq !== r.p0 || okB(NV.bounds) || (D.doc && !D.doc.ph && D.doc.s.length)) { RT = null; return; }
      const W = innerWidth, H = innerHeight, v0 = appView();
      const cx = (W / 2 - v0.x) / v0.z, cy = (H / 2 - v0.y) / v0.z, z1 = clampZ(v0.z * (v0.z * 1.05 <= ZMAX ? 1.05 : 1 / 1.05));
      Object.assign(r, { v0, v1: { x: W / 2 - cx * z1, y: H / 2 - cy * z1, z: z1 }, st: 'out', p1: penSeq });
      zoomTo(r.v1); r.seq = natSeq;
      rtT = setTimeout(() => rtBack(r), 150);
    };
    requestAnimationFrame(() => requestAnimationFrame(go));
  }
  /* 到点推回；这段时间里笔落下过：等笔停 800ms 再推回（不在写字中途动纸） */
  function rtBack(r) {
    if (RT !== r) return;
    if (penSeq !== r.p1) { r.p1 = penSeq; rtT = setTimeout(() => rtBack(r), 800); return; }
    rtEnd(r);
  }
  /* 收尾（到点、换纸 / 收纸之前）：推出去了就推回原来的取景窗。只有一种不推回：推出去以后 App 报来的取景窗既不是推到的也不是原来的 = 他自己挪过纸，挪到哪就是哪 */
  function rtEnd(r) {
    if (!r || RT !== r) return; RT = null; clearTimeout(rtT);
    if (r.st !== 'out') return;
    GH = { v0: r.v0, v1: r.v1 };
    const moved = natSeq !== r.seq && !!NAT && !vEq(NAT, r.v1) && !vEq(NAT, r.v0);
    if (!moved) zoomTo(r.v0);
  }
  function natView() {
    if (!NAT) return;
    if ((RT && RT.st === 'out' && vEq(NAT, RT.v1)) || (GH && vEq(NAT, GH.v1))) return;   // 推到的那个取景窗（含推回以后晚到的回报）：网页的 V 不跟
    const o = vvOff();
    V.x = NAT.x + o[0]; V.y = NAT.y + o[1]; V.z = NAT.z; paintZoom(); if (D.open) want();
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', natView); visualViewport.addEventListener('scroll', natView); }

  /* ---------- 导出成一张图（问答面板的“带上草稿纸”）：规矩见文件头 v13 ---------- */
  const SNAP_MAX0 = 2000, SNAP_PAD = 40, SNAP_BIG = 3000, SNAP_UP = 3, SNAP_WAIT = 20000;
  const canSnap = () => !(window.B2Native && window.B2Native.ink) || !!(NI() && window.B2Native.snap);
  /* v23：App 1.10 的两个能力标记（contract.md 第 1 节，严格等于 true；没有这个键 = 旧版 App） */
  const rectApp = () => NI() && !!window.B2Native.snap && window.B2Native.snapRect === true;
  function ghostFix() { return NI() && window.B2Native.ghostFix === true; }
  /* 精确后端：浏览器（snapV2 自己画）或带 snapRect 的 App——能按纸面范围导出、知道图的确切范围，长纸才能分块 */
  const tileable = () => canSnap() && (!NI() || rectApp());
  /* 纸面范围 [x0, y0, x1, y1]：四个有限数、x1 > x0、y1 > y0 */
  const okRect = (r) => Array.isArray(r) && r.length === 4 && r.every((v) => typeof v === 'number' && isFinite(v)) && r[2] > r[0] && r[3] > r[1];
  const r2 = (v) => Math.round(v * 100) / 100;
  const snapWait = new Map(); let snapReq = Math.floor(Math.random() * 1e6) * 1000;   // 随机起数：重载前后的 req 基本不会撞
  /* 只读地取一道题的 v2 草稿（和 load 一样两边取新的那份，但不动 D、不存盘） */
  async function readDoc(id) {
    const s0 = SENT.get(id);
    if (s0) await Promise.race([s0.p, new Promise((r) => setTimeout(r, 3000))]);   // v17：刚换走的那份 POST 还没到电脑：先等它（最多 3 秒）
    const local = stored(LKEY + id, null); let srv = null;
    if (D.server !== false) {
      try { const r = await fetch('draft?id=' + encodeURIComponent(id) + '&t=' + Date.now()); if (r.ok) srv = (await r.json()).doc || null; } catch (e) {}
    }
    let pick = local && local.doc && (!srv || (local.doc.t || 0) > (srv.t || 0)) ? local.doc : srv;
    if (s0 && s0.doc && (!pick || (s0.doc.t || 0) > (pick.t || 0))) pick = s0.doc;   // 等不到（3 秒）：用发出去的那份
    return fix(pick ? JSON.parse(JSON.stringify(pick)) : null)[0];
  }
  const boxOf = (bs) => bs.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const pad = (b, k) => [b[0] - k, b[1] - k, b[2] + k, b[3] + k];
  /* 浏览器导出：v2 笔迹画到离屏 canvas。rect（v23）：按这个纸面范围导出（规矩见头注释 v23 第 1 条）；doc0：snapTiles 一次读好传进来，不每块都去电脑取 */
  async function snapV2(id, max, rect, scale, doc0) {
    const SNAP_MAX = max || SNAP_MAX0;
    const doc = doc0 || (D.id === id && D.doc && !D.doc.ph ? D.doc : await readDoc(id));
    const ss = doc.s.slice(); if (D.id === id && D.cur && D.cur.st && D.cur.st.p.length && !ss.includes(D.cur.st)) ss.push(D.cur.st);
    const ink = ss.filter((x) => !x.e);
    if (!ink.length) return { ok: false, why: 'empty', bounds: null };
    const bounds = boxOf(ink.map(bbox)).map(r2);
    let r = pad(boxOf(ink.map(bbox)), SNAP_PAD), part = false;
    if (rect) {   // v23：按范围导出。有没有笔迹按每一笔的外框（含笔宽）和 rect 相不相交（同 contract.md 3.1）
      r = rect.slice();
      if (!ink.some((st) => { const b = bbox(st); return b[2] > r[0] && b[0] < r[2] && b[3] > r[1] && b[1] < r[3]; })) return { ok: false, why: 'empty', bounds };
    } else if (Math.max(r[2] - r[0], r[3] - r[1]) > SNAP_BIG) {
      part = true;   // v17：只取了一部分（exam.js 交整张、提示他）
      /* 太大：取现在看到的那块（收着时用这道题存的取景窗）和笔迹相交的地方 */
      const W = innerWidth, H = innerHeight;
      let v = { x: 0, y: 0, z: 1 };
      if (D.id === id && D.doc === doc) v = { x: V.x, y: V.y, z: V.z };
      else if (doc.view) v = { x: W / 2 - doc.view.cx * doc.view.z, y: H / 2 - doc.view.cy * doc.view.z, z: doc.view.z };
      const vis = [-v.x / v.z, -v.y / v.z, (W - v.x) / v.z, (H - v.y) / v.z];
      const seen = ink.map(bbox).filter((b) => b[2] > vis[0] && b[0] < vis[2] && b[3] > vis[1] && b[1] < vis[3]);   // 看得见的那几笔，再收紧到它们四周
      const b = seen.length ? pad(boxOf(seen), SNAP_PAD) : null;
      r = b ? [Math.max(vis[0], b[0]), Math.max(vis[1], b[1]), Math.min(vis[2], b[2]), Math.min(vis[3], b[3])] : pad(bbox(ink[ink.length - 1]), SNAP_PAD);
    }
    const w0 = r[2] - r[0], h0 = r[3] - r[1], L = Math.max(w0, h0);
    let s = rect && scale > 0 && isFinite(scale) ? Math.max(0.25, Math.min(3, scale)) : Math.min(SNAP_MAX / L, SNAP_UP);   // v23：给了 scale（只在按范围时用）夹在 0.25–3
    if (L * s > SNAP_MAX) s = SNAP_MAX / L;   // 最长边超过上限：按上限缩
    const w = Math.max(1, Math.min(SNAP_MAX, Math.round(w0 * s))), h = Math.max(1, Math.min(SNAP_MAX, Math.round(h0 * s)));
    const layer = document.createElement('canvas'); layer.width = w; layer.height = h;
    const g = { c: layer.getContext('2d'), x: -r[0] * s, y: -r[1] * s, z: s, r: 1, pal: PAL.day };   // 橡皮在这张透明层上擦，擦不到白底
    ss.forEach((st) => drawAll(st, g));
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const o = out.getContext('2d'); o.fillStyle = '#fff'; o.fillRect(0, 0, w, h); o.drawImage(layer, 0, 0);
    const data = out.toDataURL('image/jpeg', 0.85); layer.width = layer.height = out.width = out.height = 0;
    if (!/^data:image\/jpeg;base64,/.test(data)) return { ok: false, why: 'error' };
    return { ok: true, data, w, h, box: rect ? rect.slice() : r.map(r2), part, bounds, scale: s };
  }
  function snap(key, o) {
    const id = typeof key === 'string' && key ? key : keyNow(), mx = o && +o.max > 0 ? Math.max(200, Math.min(2500, Math.round(+o.max))) : SNAP_MAX0;
    const rect = o && o.rect != null ? o.rect : null, sc = o && +o.scale > 0 && isFinite(+o.scale) ? +o.scale : null;   // v23：按范围导出
    if (!canSnap() || (rect && !okRect(rect))) return Promise.resolve({ ok: false, why: 'error' });
    if (!NI()) return snapV2(id, mx, rect, sc).catch(() => ({ ok: false, why: 'error' }));
    if (rect && !rectApp()) return Promise.resolve({ ok: false, why: 'error' });   // v23：旧 App 不认 rect（会照老规矩导、图的范围对不上），不发
    return new Promise((res) => {
      const req = ++snapReq;
      const t = setTimeout(() => { if (snapWait.delete(req)) res({ ok: false, why: 'error' }); }, SNAP_WAIT);
      snapWait.set(req, { id, f: (o) => {
        clearTimeout(t);
        const v110 = !!o && 'bounds' in o;   // v23：1.10 起每个回复都带 bounds（contract.md 第 6 节末）
        if (o && o.ok && typeof o.data === 'string') {
          const out = { ok: true, data: o.data, w: +o.w || 0, h: +o.h || 0 };
          if (v110) { out.box = okB(o.box); out.bounds = okB(o.bounds); out.part = o.part === true; if (+o.scale > 0) out.scale = +o.scale; }
          if (rect && !(out.box && out.box.every((v, k) => Math.abs(v - rect[k]) < 0.01))) { res({ ok: false, why: 'error' }); return; }   // 按范围导出却没回对的 box：范围不知道，按导不出
          res(out); return;
        }
        /* 原生这边没有新笔迹：这道题要是有旧的 v2 网页笔迹（屏幕上垫底看得见），把它们画出来附上；也没有才算空。
           v23 按范围导出：App 的图里不含 v2 笔迹（contract.md 3.3），这页有新笔迹（bounds 不是 null）就只认 App 的；这页根本没有新笔迹才看 v2 */
        if (o && o.why === 'empty') {
          if (rect && v110 && okB(o.bounds)) { res({ ok: false, why: 'empty', bounds: okB(o.bounds) }); return; }
          snapV2(id, mx, rect, sc).then(res, () => res({ ok: false, why: 'error' })); return;
        }
        res({ ok: false, why: 'error' });
      } });
      const m = { k: 'snap', id, req, max: mx };
      if (rect) { m.rect = rect.slice(); if (sc) m.scale = sc; }
      tell(m);
    });
  }
  /* ---------- v23 长纸切块（规矩见头注释 v23 第 2 条） ---------- */
  const TILE = { tileW: 2000, tileH: 1400, overlap: 120, px: 2500, maxTiles: 16 }, LONG = 2000;
  const longOf = (b) => { const r = okB(b); if (!r) return false; const p = pad(r, SNAP_PAD); return Math.max(p[2] - p[0], p[3] - p[1]) > LONG; };
  /* 一个方向 [a0, a1] 切成长 T 的段：放得下就一段（就是全长）；否则 n = ⌈(L − O) / (T − O)⌉ 段，均匀摆开、首尾贴边，相邻重叠 T − 步长 ≥ O */
  function axis(a0, a1, T, O) {
    const L = a1 - a0; if (L <= T) return [[a0, a1]];
    const n = Math.ceil((L - O) / (T - O)), step = (L - T) / (n - 1);
    return Array.from({ length: n }, (_, k) => (k === n - 1 ? [a1 - T, a1] : [a0 + k * step, a0 + k * step + T]));
  }
  /* 范围 R 怎么切：{rects（从上到下、从左到右）, tw, th（块的大小，放大过的）, scale（像素 / 纸面单位）, squeezed, land（横块）} */
  function tileGrid(R, o0) {
    const o = Object.assign({}, TILE, o0 || {}), O = o.overlap;
    const cnt = (tw, th) => axis(R[0], R[2], tw, O).length * axis(R[1], R[3], th, O).length;
    const nL = cnt(o.tileW, o.tileH), nP = cnt(o.tileH, o.tileW);   // 横块 / 竖块
    const land = nL < nP || (nL === nP && innerWidth >= innerHeight);
    let tw = land ? o.tileW : o.tileH, th = land ? o.tileH : o.tileW, squeezed = false;
    for (let g = 0; g < 200 && cnt(tw, th) > o.maxTiles; g++) { tw *= 1.1; th *= 1.1; squeezed = true; }   // 块太多：块等比放大到装得下
    const rects = []; axis(R[1], R[3], th, O).forEach(([y0, y1]) => axis(R[0], R[2], tw, O).forEach(([x0, x1]) => rects.push([x0, y0, x1, y1].map(r2))));
    return { rects, tw, th, scale: o.px / Math.max(tw, th), squeezed, land };
  }
  async function snapTiles(key, o0) {
    const o = Object.assign({}, TILE, o0 || {}), id = typeof key === 'string' && key ? key : keyNow();
    if (!tileable()) return { ok: false, why: 'error' };
    try {
      /* 这页的范围：浏览器读 v2 稿；App 先看给的 / 回复里的 bounds（新笔迹），没有新笔迹的页按浏览器的办法画 v2 */
      let doc = null, bounds = okB(o.bounds), mode = 'rect';
      if (NI() && !bounds) { const x = await snap(id, { max: o.px }); if (!x.ok && x.why !== 'empty') return { ok: false, why: 'error' }; bounds = okB(x.bounds); }
      if (!NI() || !bounds) {
        mode = 'v2'; doc = D.id === id && D.doc && !D.doc.ph ? D.doc : await readDoc(id);
        const ss = doc.s.slice(); if (D.id === id && D.cur && D.cur.st && D.cur.st.p.length && !ss.includes(D.cur.st)) ss.push(D.cur.st);
        const ink = ss.filter((x) => !x.e); if (!ink.length) return { ok: false, why: 'empty' };
        bounds = boxOf(ink.map(bbox)).map(r2);
      }
      const R = o.rect && okRect(o.rect) ? o.rect.slice() : pad(bounds, SNAP_PAD).map(r2);
      const one = (rect, scale) => (mode === 'v2' ? snapV2(id, o.px, rect, scale, doc).catch(() => ({ ok: false, why: 'error' })) : snap(id, { rect, scale, max: o.px }));
      const over = await one(R, null);
      if (!over.ok) return { ok: false, why: over.why === 'empty' ? 'empty' : 'error' };
      const G = tileGrid(R, o), tiles = [];
      for (let k = 0; k < G.rects.length; k++) {
        if (o.onTile) try { o.onTile(k + 1, G.rects.length); } catch (e) {}
        const x = await one(G.rects[k], G.scale);
        if (x.ok) tiles.push({ i: tiles.length + 1, data: x.data, w: x.w, h: x.h, box: G.rects[k].slice() });
        else if (x.why !== 'empty') return { ok: false, why: 'error' };   // 有一块导不出：整个不分（exam.js 退回一张图）
      }
      return { ok: true, over: { data: over.data, w: over.w, h: over.h, box: R }, tiles, exact: true, mode, squeezed: G.squeezed, bounds, region: R };
    } catch (e) { return { ok: false, why: 'error' }; }
  }

  /* ---------- Apple Pencil 双击（原生套壳派发） ---------- */
  addEventListener('b2-pencil-doubletap', () => {
    if (!D.open) { ui.tool = 'pen'; saveUI(); paintTool(); open().then(() => flash('pen')); return; }
    ui.tool = ui.tool === 'pen' ? 'eraser' : 'pen'; saveUI(); paintTool(); closePops(); flash(ui.tool);
  });
  window.B2PencilDoubleTap = () => window.dispatchEvent(new CustomEvent('b2-pencil-doubletap'));

  /* 这份纸有没有笔迹（考试模式交卷时数“没作答”用，只是估计）：不知道 → null。
     App 里看它报的新笔迹范围（v18：不是当前打开的那份读 NB），浏览器里看 v2 笔迹（只有当前载入的那份知道） */
  function hasInk(key) {
    const id = typeof key === 'string' && key ? key : keyNow(), nb = natB(id);
    if (nb && nb.b) return true;
    if (!here(id)) return nb ? false : null;   // App 存过这份、范围是空的 → 没字
    return D.doc.s.some((x) => !x.e) || !!(D.cur && D.cur.st && !D.cur.st.e && D.cur.st.p.length);
  }
  /* snap(key) 会取纸面上哪一块（v16，考试模式圈选换算用）：只在这份纸是当前载入的、取的是全部笔迹包围盒那一档时知道，否则 null */
  function snapBox(key) {
    const id = typeof key === 'string' && key ? key : keyNow(), nb = natB(id);
    let b = nb && nb.b;   // App 有新笔迹：导出只取新笔迹（同 snap）；v18 不是当前打开的那份读 NB
    if (!b) {
      if (!here(id)) return null;
      const ss = D.doc.s.slice(); if (D.cur && D.cur.st && D.cur.st.p.length && !ss.includes(D.cur.st)) ss.push(D.cur.st);
      const ink = ss.filter((x) => !x.e); if (!ink.length) return null;
      b = boxOf(ink.map(bbox));
    }
    const r = pad(b, SNAP_PAD);
    return Math.max(r[2] - r[0], r[3] - r[1]) > SNAP_BIG ? null : r;
  }
  /* v17：这份纸导出会不会太长（只取看得见的那块）：'fit' / 'big'；不知道、没有笔迹 → null（v18：App 里不是当前打开的那份读 NB） */
  function snapFit(key) {
    const id = typeof key === 'string' && key ? key : keyNow(), nb = natB(id);
    if (snapBox(id)) return 'fit';
    if (nb && nb.b) return 'big';
    if (!here(id)) return null;
    const ss = D.doc.s.filter((x) => !x.e);
    return ss.length || (D.cur && D.cur.st && D.cur.st.p.length) ? 'big' : null;
  }

  window.Kit = window.Kit || {};
  Kit.draft = { D, ui, V, open, close, flush, render, fix, homeView, setView, snap, canSnap, hasInk, snapBox, snapFit, keyNow, get doc() { return D.doc; }, get gesture() { return G; },
    snapTiles, tileable, longOf, tileGrid, ghostFix,   // v23 长纸分块（exam.js v14）
    /* v20 翻页：pgOf(键) 拆键；pages(键, {all}) 这一来源（all：整本）的页 [{k, run, q, n, ink, w}]（同步，本机 + 上次从电脑取的）；
       pagesAsync 先去电脑上取一次（最多等 2.5 秒）；book() 当前这本；go(键) / flip(±1) / addPage() 翻页、加页；fetchPages 测试用 */
    pgOf, pgKey, pages: pagesOf, pagesAsync, book: () => { const bk = curBook(); return bk && { t: bk.t, q: bk.q, own: bk.own, cur: bk.cur, list: bk.list.map((x) => ({ k: x.k, ink: x.ink, w: x.w })), touched: bk.touched }; },
    go: goPage, flip, addPage, fetchPages, PG,
    nb: (key) => natB(typeof key === 'string' && key ? key : keyNow()),   // v18 诊断 / 测试：App 里这份纸存下的范围
    /* 诊断：工具条上有没有"按着没松"的残留（测试在触摸被取消之后看） */
    dbg: () => ({ down: !!downEl, touchPending: !!touchPending, lastClose }),
    /* App 调：at 是 App 画布现在的取景窗 {x, y, z}（屏幕 = 纸面 × z + (x, y)），旧 v2 笔迹跟着它画 */
    native: NI() ? {
      update(o) {
        const can = !!(o && o.undo === true), b = o && Array.isArray(o.bounds) ? o.bounds : null;
        /* v20.1：写没写只认 undo === true。App 换纸 load() 开头（InkLayer.swift:671–672）、读完盘（689–690）、从电脑拉回整张（700–701）、收纸（closeUI）
           报之前都先 removeAllActions，undo 一定是 false；写字、擦字以后 PencilKit 登记了撤销，报 true（1038–1062 → tellUndo 468–477）。
           回报不带 id，网页只能数次数；连翻两页、App 卡一下时次数会错位，以前会把"只看过"的页记成刚写过（独立审查必须改 1）。
           换纸以后、App 还没报过 undo = false（还没处理到这次换纸）之前来的 undo = true：是上一张纸刚交到画布的那一笔（抬笔后马上翻页 / 收纸，
           App 把换纸排在这一笔后面，最多等 300ms，250–255 / 215–230），记在上一张上，不算这一张的次数 */
        if (NV.n === 0 && NV.prev && can) { keepNB(NV.prev, b); if (okB(b)) noteWrite(NV.prev); return; }   // 复核：prev 可能就是 id（› 再 ‹ 翻回来了），一样记在 prev 上
        NV.undo = can; NV.bounds = b; NV.n++;
        if (NV.n === NV.need && NV.id && D.open && !okB(b) && nudgeOn() && !ghostFix()) retile(NV.id);   // v22：App 读完这张纸、是空纸：推一下缩放逼 PencilKit 重画瓦片；v23：App 1.10（ghostFix）自己换画布，不推
        if (nvOK()) keepNB(NV.id, NV.bounds);   // v18：App 读完这份纸以后报的才存（之前那几次是上一张纸的 / 空画布的）
        if (nvOK() && NV.n > NV.need && can && okB(NV.bounds)) noteWrite(NV.id);   // v20：读完盘以后又写了一笔（v20.1：只认 undo = true）= 这页刚写过
        paintUndo();
      },
      /* App 撤销了一次清空：放回那一次清掉的旧稿（最后一次清空对应最后一次撤销） */
      unclear() {
        const c = D.clears.pop(); if (!c || c.id !== D.id || !D.doc || !c.s.length) return;
        D.doc.s = c.s.concat(D.doc.s); putV2(); render();
      },
      at(v) {
        if (!v || !isFinite(+v.x) || !isFinite(+v.y) || !(+v.z > 0)) return;
        NAT = { x: +v.x, y: +v.y, z: +v.z }; natSeq++; if (GH && !vEq(NAT, GH.v1)) GH = null; natView();
      },
      /* App：连上电脑了 / 回到前台了，补传待传的旧稿 */
      retryPending,
      /* App：画布上笔落下了（掌根先压在工具条上、笔后落下）：工具条上还没抬起的那一下作废 */
      penDown() { downEl = null; penSeq++; },
      /* App 交回导出的图：{req, ok, data, w, h} 或 {req, ok: false, why} */
      snap(o) { const w = o && snapWait.get(o.req); if (w && (o.id == null || o.id === w.id)) { snapWait.delete(o.req); w.f(o); } },   // 带 id 的 req 和 id 都对上才认；v18：不带 id（36f31b9 的 1.9 包）只按 req 认（req 随机起数）
    } : null };
})();
