/* kit/exam.js：考试模式——整卷做题、错题重做（方案 design/考试模式.md，阶段 A + 阶段 B）。
   入口：选题抽屉里卷子那一层（第 2 层；按题型排时第 3 层也有）顶上开关下面一行入口条（shell.js 的 paneHTML 调 bar()）：
     没有做题中的作答 → 「整卷做题」，有错题再加「错题重做 · n」；有一份做题中的 → 只有「接着做 · k/N」；交过卷的 → 再加「成绩单」（还有等判卷的题时带个小点）。
     错题 = 这套卷子里每题最新一次记录（GET /records + 本机 b2answers，同抽屉格子的颜色）是做错或“不会”的。
   做题屏叠在讲解上面（S.exam，.app.exam），讲解那一页原样留在底下：左栏题干（主观题是原卷长图 / 题干加一行提示），右边原卷图（点一下放大、双指缩放），
     底下 ◀ 题号条 ▶ 交卷。不出解析、答案、读题；q.json 的 answer 交卷前不上屏。草稿纸每题一份新纸：Board2.draftKey = <draft>-<题号>（kit/draft.js v15）。
   交卷：草稿纸开着先收起；任何时候都确认一次（有没作答的说几道没作答 ui.exam.sure，全答了 ui.exam.sureAll）。
     交卷后本机先判好选择题出成绩单（断网也能看），再 POST /exam/submit，服务端自己判一遍、同步进作答记录，回来的结果为准。
   成绩单：一行一题，点一行进这道题的讲解（open(id, {review})），右上角 ‹ 或讲完再往下走回成绩单；× 回到进考试模式之前那道题那一步。
   存档：作答一改先存本机（localStorage b2exam：{runs: {<run>: run.json 的字段 + dirty + subPending + labels + empty + selfQ + gone}, cur: {run, i}, ap: {<run>: {题号: 并进作答记录时那条结果的签名}}}），
     2 秒内没有新改动 POST /exam/save；发不出去（断网、App 离线、8409 还是旧 server.py 回 404）留着 dirty，每 25 秒和开机时再发。
     开机对账：两边各一份时 state 靠后的赢（doing < dropped < submitted < grading < graded）；都在做题中时按题合并（每题取 t 新的）。
     做题屏开着时记 cur；刷新 / App 被杀后回来直接回到那一题；点 ‹ 退出后清掉。
   判完的结果按 design/考试模式.md 4.4 的表改本机 S.ans、存 b2answers（电脑那份服务端已写）；本机那条比这次交卷还新就不盖。
   演示：地址带 ?exam=demo 用 b2examDemo、草稿键前缀 xd、请求带 demo（服务端存 data/exam/_demo/）；结果记在 b2examDemoAns，不碰 b2answers 和 data/answers/。
   界面上的字全在 kit/ui.json 的 ui.exam.*（Gemini 写）。
   v2（2026-12-07，阶段 B：圈选 + 判卷管线，方案 2.6、6.1；同批修阶段 A 审查的 8 条）：
     圈选：做题屏主观题左栏多一个按钮 #exMk，点开浮层 #exMark：Kit.draft.snap(这题的草稿键, {max: 2500}) 导出的图铺满，
       一根手指 / 笔拖一下或画个圈 = 圈一个方框（取外接矩形），两指放大挪动（电脑上滚轮挪、按住 Ctrl 滚轮缩放）；能重圈，"整张交"清掉框，× 不存。
       存进 ans[题号].sel {x, y, w, h（占图宽高的比例）, iw, ih（圈的时候图的像素）, pr（那张图在纸面上的范围，Kit.draft.snapBox，draft.js v16）, t}，本机和 run.json 都存。
       离开这题时（leaveQ）图的范围变了（圈完又往框外写）按纸面坐标换算到新图上；交卷时重新导出，图的像素和 iw/ih 对得上就按比例裁，对不上交整张（lost）。
       题号条：圈了的 .mk，没圈有字的 .done，空的空心。
     交卷：点交卷先逐题导出主观题（遮罩 #exSnap 数 k/n）。导出是空的（snap 回 why: 'empty'；浏览器里还要 /draft 取得到才算数，取不到按导不出）当场记没做，
       确认框里"还有 n 道没作答"用导出的结果（导不出的按 ink 估）。确认交卷：本机先判选择题出成绩单，submit 带 pics {题号: 'empty'}；
       电脑收下以后逐题 POST /exam/img（圈了的裁好带 crop，没圈的整张，对不上的整张带 lost），传齐电脑把 state 推到 grading，监听领 GRADE 任务判。
       传不上的（断网、App 被杀、刷新、导不出）：成绩单那一行"图还没传上"（st.up）；开机、全局每 25 秒、成绩单开着时各补一次（每次重新导出，不靠内存）；
       电脑上已经有的不再传。旧版 App 导不出：成绩单左栏 ui.exam.noPic。
     成绩单：主观题行右边缩略图（GET /exam/img，点了用 #sheet 看大图）；"看不清"的行有 自己判 对 / 错（POST /exam/self，断网先记 selfQ 再补发）；
       判卷中且 /exam/run 带回的 watcher 不在线时左栏 ui.exam.noGrader。重做错题 = 错的 + 没做的 + 看不清且没自判的。
     审查修：① prune 每套卷子最新一份交过卷的一直留着（成绩单入口不丢、不反复取），已并进作答记录的签名另存 E.ap（删本机副本不丢）；
       ② /exam/save 回 stale 不当存上，取电脑那份按题合并（每题取 t 新的，本机取消过的看 gone）再发；③ 服务端 submit 重发（dup）也同步；
       ④ 正在发时又改了：记下来，回来马上再发；⑤ 从空讲解页进来的，关成绩单回空状态（A.showEmpty）；⑥ 数学题型取不到不开考（toast ui.exam.noTypes）；
       ⑦ 对账换了当前这份就整屏重画、停在原题；同一套卷子只认一份做题中，留最近改过的，别的题目一样就按题并进去，再标 dropped（电脑上文件留着）；
       ⑧ 开机先对账（最多等 4 秒，等不到按离线走）再接回做题屏；做题中两份对不上按题合并，不整份盖。
   v3（2026-12-07，阶段 C：题目包 + 做错练同类题）：
     题目包：题库里有、没有讲解页的卷子（2024–2026 的 408 和数学一）。GET /exam/bank 列出哪几套，题从 bank/<408|math>/<年>/index.json 读（BK），
       题号同真题（408 2026-07、数学 m2025-17），放进 S.bankIds 给 shell.js 的 pool()，抽屉里和别的年份一样出卷子、出入口条。
       做题屏：408 右边是白底原卷 q.png（index 标了 qFix 的用补过漏印的 q_fix.png），左栏题干、选项取 index 的 stem / opts；
       数学左栏 stemTex / optsTex（Kit.math.rail），右边白天 q.png、夜里 q_dark.png。选择题答案取 index（数学取 answerTex 里的字母）。
       答案有争议的（index 的 answerUnsure + answerAlt，2026 408 第 11、17、20、37 题）：选哪个都算对，res 记 alt，成绩单这行写"答案 A / C"加一个小标记 ui.exam.disputed。
       这几套的题没有讲解页：成绩单点这一行、抽屉点这道题的格子 → 看图层 #exSol（原题图 + 官方解析图，上下滑、点一下放大、双指缩放，× 回去）；
       抽屉里还没做过（没有作答记录）的题只给原题图，不出解析（ui.exam.solLater）。
     做错练同类题：成绩单上错的、没做的（看不清自己判了错的也算）行多一个按钮（文字沿用 ui.mock.go），点了进补练 Kit.mock.start(tag)：
       408 取 unit 前两级（os-2.3.5 → os-2.3），数学按 topic 对 kit/toc.json 的 mathTag（讲次 L01–L30），都用 Kit.mock.tagOf；补练题库里没有这个 tag 的（L07）不出按钮。
       补练退出（×）回到成绩单这一行（mock.js v6 的 back 回调）。
     同批修阶段 B 独立审查（编号同审查意见）：
       1 写得太长（笔迹包围盒超过 3000，导出只取看得见的那块）：圈选浮层出一行 ui.exam.markLong、不让圈，只能整张交；圈的时候没记下纸面范围（pr）的、
         交卷时导出的图只是一部分（浏览器 snap 带 part）的，一律交整张带 lost；浏览器里 snap 带回纸面范围 box，和 pr 对不上就按纸面坐标换算，换算不了交整张。
         离开这题时（leaveQ）这份纸已经太长了：圈选的 pr 去掉（交卷走整张）。
       2 交卷确认框开着时：#exSure 进 draft.js 的 ABOVE（网页不收笔；纸收着时 App 的草稿纸按钮藏，v5 起确认框一出来就立刻报、不等 0.4 秒的轮询），Pencil 双击也拦；点"交卷"时这一题的草稿纸要是动过（签名对不上 / 开着），
         这一题重新导出再交。
       3 App 回"空"、可这题记过有字或圈过：再要一次，还是空按导不出（不记没做、不删圈选），等后台补传。
       4 取消过的作答 gone 随存档发电脑（服务端合并时取消的不复活），对账时两边的 gone 合并，不丢。
       5 这台的那份在别处被并掉（dropped）、本机还有收到 409 之前写的：记 E.orphans，对账后按题并进留下的那份。
       6 并进作答记录用交卷那天（run.day），本机那条（日期 + 时刻）比这次交卷新就不盖。
       7 传图被电脑拒收（400 / 413 / 415 / 500）：缩到 1600、网页这边重新压成 JPEG 再试一次；还不行 POST {fail: true}，那一行写 ui.exam.upFail、可以自己判对错；
         发 fail 也被拒（电脑还是旧 server.py）的记 upBad，两轮以后不再试。别的题照常传、照常判。
       8 整理遮罩 #exSnap 有"取消"（#exSnapX，回做题屏）；每题最多等 12 秒（等满的不再要第二遍），总共最多 40 秒，连着两题导不出就停，剩下的交卷后补；
         后台补传一轮最多 60 秒、连着两题导不出就停。
       9 圈选浮层点"完成"整张交：t 也换新。
       10、11 服务端补同步、rev：对账时 rev 和本机的不一样也重取（--fix 改判结果总数不变也能取到）。
       12 导出前先 Kit.draft.flush()；draft.js v17 的 readDoc 等上一题还没落地的 POST。
       13（阶段 A）这套卷子有做题中的那份时，入口条不出上一份的「成绩单」（免得做题时看到答案）。
   v4（2026-12-07，阶段 C 回归修）：讲解题的 q.json 自己带 bank 字段（字符串，题库出处），v3 把它当成题目包的题，
     讲解题的综合题左栏不出原卷长图、右边图走了题目包那条路；改成只认 q.bank === true（阶段 A 验收第 6 条抓到）。
   v5（2026-12-07，终审修，draft.js v18；对照套壳 App 1.9 的 InkLayer.swift / OfflineProxy.swift）：
     1 App 收纸后报的范围是 null：draft.js v18 按纸存，hasInk / snapBox / snapFit 对刚收起的那份也对了（圈选的 pr、太长、leaveQ 记有字都靠它）。
     2 "记过有字、App 却一直回空"（导出 again）：交卷前整理、后台补传每遇到一次记 r.snapAgain[题号]，累计 2 次就不再要了——
       确实是他自己清空的（App 存下的范围是空的，或者取消记录比作答新）按没做（empty）；否则发 fail: true（why: empty），成绩单出 upFail 让他自己判，
       整份卷子照常进判卷。App 存下的范围是空的（他清了纸）时 snapQ 一开始就不再要第二遍。
       r.snapAgain 和审查 7 的 r.upBad 只在本机：adopt 换成电脑那份时留着（以前每轮补传后的对账都把 upBad 清零，"两轮以后不再试"到不了）。
     4 App 会把所有 200 的 GET 存下来、断网时拿旧的回（缓存键只去掉 t=）：/exam/ 的 GET（/exam/bank 除外）多带一个每次不同的 nv=，
       离线时取不到（App 回 504 offline）就按离线走；名字里带 "v=" 的缓存 App 每写一份会删掉同一路径旧的，不会越存越多。
     6 App 的导出回复不带 box / part：交卷时按 draft.js 存下的范围看这份是不是太长（snapFit = big），太长的整张交（只是看得见的那块），不按比例裁。
   v6（2026-12-07，真机反馈：交完卷回看时草稿纸是白的）：成绩单点进讲解 / 点开看图层时，草稿纸用这次作答这一题的那张（draft.js v19）：
     讲解：open(id, {review: {run, dk: <draft>-<题号>, q: 题号}})；看图层：#exSol 加 .ink、Board2.draftSol = 那张的键，关掉清掉。
     重做错题的成绩单一样（那份的 draft 就是那次重做的纸）。抽屉、薄弱点点开的看图层不带。回看时写的字只存在那张纸上：
     交上去的图、判卷结果都不动（交卷后的补传仍按键导出，和以前一样）。看图层 .ink 开着时 Pencil 双击照常开草稿纸；
     成绩单上网页的草稿纸按钮量不到，App 的按钮画在看图层顶栏右边的占位 #exSolDb（exam.css v4）。
   v7（2026-12-07，草稿纸翻页，draft.js v20）：一题的草稿可以有好几页（这次作答的页 <draft>-<题号>、<draft>-<题号>_2……，做题屏只看得到这次的）。
     圈选记在哪一页圈的（sel.pg，第一页不写），导出、裁图、上传都用那一页；没圈的交卷时交这次作答里最后写过字的那一页（整页，规矩同以前"没圈有字交整张"），
       那页导出是空的再往前找，这次作答所有页都空才记没做。交卷时导出的是哪一页记在本机 r.subPg（交卷后补传、回看用；不发电脑）。
     有没有字（题号条、交卷确认、leaveQ）：这次作答这道题有一页有字就算有。回看（成绩单点进讲解 / 看图层）停在交上去的那页（不知道就这次最后写过的那页）。
   v7.1（2026-12-07，独立审查后）：点了"圈出答案"、没圈直接确定（整张交）的也记下当时那页（ans.pg，第一页也写），交卷交这一页。
     上传图时带 pg，电脑存进 pics[id].pg（exam_lib），回看先认它，再认本机 r.subPg；电脑是旧 exam_lib 时这个字段被丢掉，退回本机的。
     busyDrafts()：还在做、或者还有图没传完的作答前缀（draft.js 平时场景不默认停在这些作答的页）。
     复核后：整张交时看的那页（ans.pg）导出是空的（后来擦光了、改在别的页写）：退回普通挑法（这次作答最后写过字的那页，往前找），都空才记没做。
       电脑记的 pics.pg、本机 subPg、圈选的页仍是定死的（交上去 / 圈过的就是那页）。
   v9（2026-12-10，小问给分；方案 design/考试模式.md "小问给分"一节，tools/exam_lib.py 同批）：
     综合题 / 解答题判卷结果多 score、full、est、parts [{k, label, s, max, why, est?, u?}]（判卷员照评分表按小问给分；r 照旧：满分 ok、其余 no）。
     成绩单：这种行的状态小牌换成"得分/满分"（data-p：full 满分、part 部分分、zero 0 分、u 有小问看不清），行尾另起一整行列每一问（标签、得分/满分、理由；.exrow.haspt），
       分值是估的（评分表 source est）小牌后面一个不起眼的标记 .exest（ui.exam.est，title ui.exam.estTip）；没有 parts 的旧记录照旧显示。
     左栏多一行总分 .exsum（ui.exam.total、ui.exam.ptUnit）：每题满分取电脑给的 pts {题号: {f, est}}（exam_lib.with_pts 现算：选择题 408 每题 2 分、
       数学按题库 score、综合题 / 解答题有评分表按它、没有按题干），没有 pts（断网交卷还没对上）时 408 选择题按 2 分、别的算"还定不了"。
       得分：有 parts 的取 score；对 = 满分；没做 = 0；选择题、填空题错 = 0；等判卷、看不清没自判、旧的没有小问分数的综合题 / 解答题判错 = 还定不了，
       不算进得分（满分照算），左栏一行 ui.exam.scorePend（{n} 题）。满分不知道的题两边都不算、也记进 {n}。
     自己判：有 parts 的看不清只是其中几问时，提示换成 ui.exam.selfPart；点"算对"看不清的那几问记满分、"算错"记 0，再按总分定对错（同 exam_lib.self_judge），
       按钮亮哪个看 x.self（他点的），r 可能是 no（别的问扣了分）。
   v10（2026-12-11，草稿思路分析；方案 design/考试模式.md "草稿思路分析"一节，tools/exam_lib.py 同批）：判卷员看他这道题的全部草稿页写一段思路分析（不改分）。
     交卷：submit 带 dvOn（App 导得出图时），电脑记 run.dv.q（要传草稿页的题：非空的主观题、做错 / 没选的选择题；对的选择题不传）。
     交卷后 dvUpload（接在交卷图 upload 后面；开机、每 25 秒、成绩单开着时都补；交卷图还没传完的那份先不传草稿页，免得拖慢出分）：
       逐题取这次作答这道题的页（Kit.draft.pagesAsync(<draft>-<题号>)，draft.js 只列这一次的页，平时的页、别次作答的页不会带上；
       主观题确定是空的不导、不知道的也导，选择题只导确定写过的；交卷时带 dvSkip：本机知道的页一页都没写过的选择题，电脑不把它们排进 dv.q），
       一页一页导出（最长边 DVPX = 1600，一次只发一张），POST /exam/img {run, id, dv: 页键, data, w, h}；导出是空的发 empty；
       被电脑拒收（不是没连上）缩到 1000 再试，还不行发 fail；fail 也被拒收（413 超页数 / 超体积、400 等永久拒收）这页放弃、接着传后面的，不当"没连上"重试；
       一题只传前 40 页有笔迹的，其余列进 dvDone 算缺页；导不出的那页累计两轮还导不出发 fail（why snap）；
       交卷以后（回看时）又在这页写过 / 清过的（draft.js PG 记的时刻晚于交卷）不导，发 fail（why later），分析里按缺页写；
       传到哪了记在本机 localStorage <LS>Dv（{run: {sent, bad, done}}），不写进 E.runs 那份作答（对账、离线比较不受影响）；
       浏览器里导出是空、可电脑列表说这页有字（App 写的 pk 页，浏览器画不出来）：不发，留给平板传；这次打开网页里这题不再试（DVB），不每 25 秒空转。
       一题的页都有了结果发 {run, id, dvDone: [这次列的页键]}（电脑记缺页）。没连上就停，等下一轮；传过的页不再传。
       电脑那边判分等草稿页：从进 grading 起等 5 分钟，每收到一页往后推 5 分钟，最多等 30 分钟，过了照样判，所以草稿页传不完不会卡住出分。
     成绩单：有思路分析（res[题号].ana.txt）的行，右边多一个小按钮 ui.exam.ana（.exanab），点了在这一行下面展开 / 收起一整行 .exana（公式照旧 KaTeX 排）；
       分析时缺页：展开的那块底下一行 ui.exam.anaMiss（{n} 页）/ ui.exam.anaPart（没传完）。展开的哪几行记在 M.anaOpen，重画时留着。
       还有题要写分析（电脑给的 anaWait）时成绩单照样每 8 秒取一次（以前只在有等判卷的题时取）。
   v11（2026-12-12，回看换题；规格 design/考试模式.md "回看换题"一节）：交卷判完后快速过一遍没做对的题。
     队列 = 成绩单 ids 按原顺序里"没做对的"（notOk：成绩单那一行的状态 rowSt 不是 ok，或有小问分且没拿满）；当前题做对了也能算邻居（nbr：往后 / 往前第一道没做对的）。
     go(id)：从回看直接去另一题，等同"回成绩单再点那一行"（讲解题 openRv → A.open(id, {review})，题目包题 solView），中间不闪成绩单；
       讲解题从看图层过去：新那页开好了才收看图层；题目包题从讲解过去：先把成绩单垫在底下（back）再开看图层。
     讲解页（.app.review）底栏两头 #rvPrev「上一题 · n」/ #rvNext「下一题 · n」（没有下一题时是"返回成绩单"，没有上一题不出）；讲到最后一步再往下走 = 点"下一题"（shell.js v45 调 nextQ）。
       左栏顶部 #rvBox"这题我做得怎样"：和成绩单那一行同一套零件（bits）：状态 / 得分、你选 · 答案或判卷说明、小问分、思路分析（默认展开）、缩略图；不出"练同类题""自己判"。
       进度条太窄（< 300）时 #app 加 .rvtight：两个钮只留字；只留字还不到 300（竖屏、新讲法左栏宽）就改 .rvwrap：两个钮挪到进度条下面一行（带题号）。这次看成绩单期间看过的题记下看到第几步（M.at），再回来从那一步接着（open 的 at）。
     看图层 #exSol 从成绩单进来时（.rv）左下 / 右下同样两个钮（#svPrev / #svNext），原题和官方解析之间放同一块；抽屉点开的（viewBank）不出。
     成绩单：讲解页留下的 .xin 不再把成绩单左栏撑宽（exam.css v7）。
     复核：换题后 350ms 内再点上一题 / 下一题不算（calm，连点两下只走一道）；钮和那一块挂在 #app.rvon 上（paintRv 加，rvOff 去），
       回成绩单 / 关成绩单时还在开的那一页开好以后不再画回看（goTok 作废）。
   v12（2026-12-12，做题屏底栏和答题卡；规格 examux/spec_bar.md，他选的样式 A）：底栏只留三件——#exPrev「上一题」（第一题变淡点不动）、
     中间 #exCardBtn「5 / 47 ▴」（点了升起答题卡 #exSheet，再点收起）、#exNext「下一题」（最后一题字换成"交卷"，点了升起答题卡，不直接交）。
     去掉常驻题号条：#exStrip 搬进答题卡，格子 56×56（.exn[data-i]、.exgap 分组、done / mk / cur 画法照旧），点一格跳过去并收起；点面板外（#exSheetScrim）收起。
     交卷钮 #exSub 搬进答题卡底部右边，行为不变（askSubmit）。换题照旧走 show(i)，键盘 ← → 照旧，不加防连点；Esc 收答题卡。
     带字钮共用 .qbtn（exam.css v8 起，回看 / 平时讲解的上一题 / 下一题同一套）。草稿纸开着时底栏和答题卡在纸上面、在报给 App 的让出区里（draft.js v23）。
   v13（2026-12-12，验收改）：纸又盖住底栏和答题卡了（和改前一样，写字时掌根碰不到"下一题"；draft.js 回到 v22，exam.css v10）。
     纸一打开（#draft 加上 on），开着的答题卡就收起；纸开着时 sheet(true) 不升起。
   v14（2026-12-12，长草稿分块交卷；方案 .claude/tmp/snapbig/design.md 第 4、5 节，draft.js v23、tools/exam_lib.py 同批）：
     只在"精确后端"（Kit.draft.tileable()：浏览器，或带 snapRect 的 App 1.10）做；旧 App 1.9 一切照旧（写太长照旧不能圈、交看得见的那块）。
     长纸 = 导出回的 bounds（这页笔迹范围）四周留 40 后最长边超过 2000，或导出只取了看得见的那块（part）。
     1 交卷整理（snapAll → prep）：没圈的长纸 Kit.draft.snapTiles 导一张总览 + 若干分块，放 CACHE（{…总览, tiles: [{i, data, w, h, box}], squeezed}）；
       分块失败退回一张图的老做法。总预算按块数加（每块 2 秒，最多 120 秒）；取消钮照旧能停；遮罩上多一行第几块 / 共几块（ui.exam.tileWait）。
     2 圈选记纸面坐标：长纸的圈选浮层把分块竖着排开（每块一张图，块之间空一点），框只能落在一块里（落在两块上按重叠多的那块收进去）；
       存 sel.pp = [X0, Y0, X1, Y1]（纸面坐标，按那一块导出时的 box 换算），x / y / w / h / iw / ih / pr 照旧按"那一块的图"写（老代码看得懂）。
       交卷按 pp 原样重新导出一张（不留边；1.25 像素 / 纸面单位，最长边 2500；圈的块比一块还大就再切块），另带 cropBox = pp；
       crop = 交的这张在整张草稿图上的位置（比例；整张 = 这页笔迹 bounds 四周留 40 的范围），和改前"圈的那块在整张图上的位置"同义。（v14 交审时是 pp 四周留 40、crop 写成 pp 在这张图里的位置，v15 改成现在这样）
       圈完再往框外写，纸面坐标不变，不会对不上。短纸照旧（pr + 比例裁）；圈的时候是短纸、后来写长了的，按 pr 和比例换成纸面坐标照样重导（不再整张带 lost）。
       圈过的那页导出是空的（擦光了）：整张（长纸是总览 + 分块）带 lost。
     3 上传（upload）：带分块的先逐块 POST /exam/img?tile=<i> {run, id, tile: i, dv: null, data, w, h, box, pg}，再 POST 总览带 tiles: [{i, w, h}]（"提交"）；
       电脑回 409 missTiles 补传缺的几块再提交一次；分块被拒（413 等）缩到 1600 再试，还不行只交总览带 tilesMiss。回应怎么认见 v15 第 1 条、v16。
       dv: null 是给没重启的老 server.py 的：老的一看到 dv 字段就走草稿页那条路，在写任何东西之前回 400 / 409（不会把分块当成整题的图收下、推进判卷）；
       新的先认 tile，回复里一定带 tile。回复里没有 tile = 老服务端：这题只交总览（和以前一样一张图），不丢图、不记 fail。
     4 成绩单、回看里点缩略图：大图依次是总览和每一块（GET /exam/img 多带 tile=i；电脑那份 pics[题号].tiles）。
     5 顺手修：确认框点"继续做题"（#exSureBack）把答题卡也收起。
   v15（2026-12-12，独立审查后改 v14）：
     1 分块请求的回应怎么认（tileSt）：带 tile = 新 server.py；不带 tile 的只有 400 / 404 / 409 / 415 的 JSON 对象（又不是离线代理回的 offline）才算老 server.py、只交总览；
       没连上（0、502 / 503 / 504、offline、带 retry 的）这题这轮不交、下轮重传；别的（不带 tile 的 413 / 500 等）按这块不收：缩小重试，还不行记缺块。
       分块请求网址带 ?tile=<i>（server.py 没读请求体就回 413 时也能带上 tile）。
     2 每一块都没传上：不带 tiles 清单、只交总览，带 tilesMiss（全部块号）——电脑记下"分块没传上、只有总览"，不再发空清单被 400 连总览一起丢。
     3 长纸圈选浮层放大上限：分块时放到任意一块能放满屏（原来最多 6 倍）。
     4 内存：圈选浮层的分块图先缩到最长边 1000 再挂、一块一块解码；交卷上传时每块传上就放掉图（只留尺寸），电脑又说缺这块时这题重新导、重新切。
     5 cutPP 按 pp 原样导出（不再四周留 40，免得露出邻行）；crop 保持原意（交的这张在整张草稿图上的位置，整张 = bounds 留 40 的范围），另带 cropBox = pp。
     6 只交了看得见那块（part）的图带 part: true，判卷材料写明。
     7 成绩单 paintCard：画出来的和上次一字不差就不动 DOM（后台补传、轮询回来都会重画，整排换掉时正好点下去的那一下会丢）。
   v16（2026-12-12，复审后）：带 tile 的 500 是电脑一时出错（文件锁等满、存盘换名失败），不再直接算这块不收：
     头一回当没连上，这题这轮停、下一轮重传；同一块连着 2 轮都是 500 才算不收（再缩到 1600 试一次，还不行记缺块）。中间别的回应把次数清零。
*/
(function () {
  'use strict';
  const S = window.Board2, A = S && S.api; if (!A) return;
  const $ = (s) => document.querySelector(s), esc = A.esc, U = A.U;
  const DEMO = new URLSearchParams(location.search).get('exam') === 'demo';
  const LS = DEMO ? 'b2examDemo' : 'b2exam', LSA = 'b2examDemoAns', DP = DEMO ? 'xd' : 'x';
  const stored = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const ORDER = { doing: 0, dropped: 0.5, submitted: 1, grading: 2, graded: 3 };
  const DONE = ['ok', 'no', 'blank', 'unclear'];
  const PAPER = /^(?:m?\d{4}|wd[1-8])$/;
  const MAXPX = 2500;   // 交去判的草稿图最长边（App 夹在 200–2500）
  const E = stored(LS, {}); E.runs = E.runs && typeof E.runs === 'object' ? E.runs : {}; E.cur = E.cur || null; E.ap = E.ap && typeof E.ap === 'object' ? E.ap : {};
  Object.values(E.runs).forEach((r) => { if (r && r.applied && typeof r.applied === 'object') E.ap[r.run] = Object.assign(E.ap[r.run] || {}, r.applied); if (r) delete r.applied; });   // v1 的 applied 搬到 E.ap
  const apOf = (run) => (E.ap[run] = E.ap[run] || {});
  const OV = DEMO ? stored(LSA, {}) : null;   // 演示：判完的结果记这里
  const persist = () => store(LS, E);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = () => new Date().toISOString();
  const bump = (...xs) => new Date(Math.max(Date.now(), ...xs.map((x) => (Date.parse(x || '') || 0) + 1))).toISOString();   // 比给的几个时刻都晚、也不早于现在
  /* M：run 正在做的那份；card 正在看的成绩单；qid 当前这题；entry 进考试模式之前停在哪（关成绩单时回去） */
  const M = { run: null, card: null, qid: null, tok: 0, entry: null, row: null, saveT: 0, pollT: 0, watcher: null, snaps: null, lastUp: 0, lastDv: 0, anaOpen: new Set(),
    at: {}, sol: null, goTok: 0, goBusy: false, boxTok: 0, goAt: -1e9 };   // v11 回看换题：at {run|题号: 看到第几步}；sol 看图层（从成绩单进的）正开着的题；goTok / goBusy 换题中；goAt 上一次换题（开始、开好）的时刻

  /* ---------- 卷子、题号、错题 ---------- */
  const paperOf = (mod, year) => (mod === 'math' ? 'm' : '') + year;
  const yearOfPaper = (p) => String(p).replace(/^m(?=\d)/, '');
  const labelOf = (mod, id) => {
    if (mod !== 'math') { const n = String(id).split('-')[1]; return String(+n || n); }
    const en = (S.entries || []).find((x) => x.id === id); return en && en.no != null ? String(en.no) : String(id).replace(/^m/, '').split('-').slice(1).join('-');
  };
  const lab = (r, id) => (r.labels && r.labels[id]) || labelOf(r.mod, id);
  /* 一道题最新一次的记录：电脑上所有日期的（抽屉打开时取的 NV.recs）、本机 S.ans、演示的结果，取 日期 + 时间 最大的那条（同 shell.js 的 mergeRecs） */
  function lastRec(id) {
    const R = A.NV.recs || A.mergeRecs(null), c = [R.last[id]], a = S.ans[id];
    if (a && typeof a === 'object') c.push({ k: (a.date || '') + ' ' + (a.t || ''), r: a });
    if (OV && OV[id]) c.push({ k: (OV[id].date || '') + ' ' + (OV[id].t || ''), r: OV[id] });
    let best = null; c.forEach((x) => { if (x && x.r && (!best || x.k >= best.k)) best = x; });
    return best ? best.r : null;
  }
  const wrong = (id) => { const r = lastRec(id); return !!r && (!!r.skip || r.correct === false); };
  const live = (r) => r && r.state !== 'dropped';
  const runsOf = (paper) => Object.values(E.runs).filter((r) => r && r.paper === paper).sort((a, b) => (a.run < b.run ? 1 : -1));
  const doingOf = (paper) => runsOf(paper).find((r) => r.state === 'doing');
  const cardOf = (paper) => runsOf(paper).find((r) => r.state !== 'doing' && live(r));
  const isAns = (r, id) => { const a = r.ans && r.ans[id]; return !!a && (!!a.choice || !!a.ink); };
  const nAns = (r) => r.ids.filter((id) => isAns(r, id)).length;
  const kindName = (r) => U(r.kind === 'redo' ? 'ui.exam.kindRedo' : 'ui.exam.kindFull');
  const paperName = (r) => U('ui.mod.' + r.mod) + ' · ' + A.yrName(yearOfPaper(r.paper));
  const hasWait = (r) => r.ids.some((id) => ((r.res || {})[id] || {}).r === 'wait');
  const subjOf = (r) => r.ids.filter((id) => r.types[id] !== 'choice');
  /* 还要传图的：主观题、还在等判卷、电脑上还没有它的图 */
  const needPic = (r) => subjOf(r).filter((id) => ((r.res || {})[id] || {}).r === 'wait' && !(r.pics || {})[id]);
  /* v7 草稿纸翻页（draft.js v20）：这次作答这道题第一页的键、这次作答这道题的页（[{k, n, ink, w}]，至少有第一页）、有没有字（有一页有就有；都知道是空的才 false；不知道 null） */
  const baseKey = (r, id) => r.draft + '-' + id;
  const pagesOf = (r, id) => (Kit.draft && Kit.draft.pages ? Kit.draft.pages(baseKey(r, id)) : [{ k: baseKey(r, id), n: 1, w: 0, ink: Kit.draft && Kit.draft.hasInk ? Kit.draft.hasInk(baseKey(r, id)) : null }]);
  function inkOf(r, id) { const ps = pagesOf(r, id); if (ps.some((x) => x.ink === true)) return true; return ps.every((x) => x.ink === false) ? false : null; }
  /* 做题屏上这道题现在翻到的那页（不在这道题上就第一页） */
  function curPage(r, id) { const b = baseKey(r, id), k = Kit.draft && Kit.draft.keyNow && S.draftKey === b ? Kit.draft.keyNow() : b, p = Kit.draft && Kit.draft.pgOf ? Kit.draft.pgOf(k) : null; return p && p.base === b ? k : b; }
  /* 圈选在哪一页（没写 = 第一页） */
  const selPg = (r, id, s) => (s && s.pg) || baseKey(r, id);
  /* 回看停在哪页：交上去的那页；不知道（别的设备交的）就这次最后写过的那页 */
  function pgFor(r, id) {
    const a = (r.ans || {})[id] || {}, pic = (r.pics || {})[id];
    if (pic && typeof pic.pg === 'string') return pic.pg;   // v7.1：电脑记的交上去的那页（换设备也在）
    if ((r.subPg || {})[id]) return r.subPg[id];
    if (a.sel && a.sel.pg) return a.sel.pg;
    if (a.pg) return a.pg;   // v7.1：整张交时看的那页
    let best = null; pagesOf(r, id).forEach((p) => { if (p.ink === true && p.w > 0 && (!best || p.w > best.w)) best = p; });
    return best ? best.k : baseKey(r, id);
  }

  /* ---------- 题目包（阶段 C）：题库里有、没有讲解页的卷子。BK：题号 → {paper, mod, year, base（题库里这道的文件夹，带 /）, e（index.json 那一条）} ---------- */
  const BK = {};
  let bankP = null;
  function loadBank() {
    return bankP || (bankP = (async () => {
      const x = await api('exam/bank');
      if (!x.ok || !Array.isArray(x.data.papers)) { bankP = null; return false; }   // 没连上 / 8409 还是旧 server.py（404）：下次再取
      let miss = false;
      await Promise.all(x.data.papers.map(async (p) => {
        if (!p || !/^\d{4}$/.test(String(p.year)) || !['exam', 'math'].includes(p.mod)) return;
        const m = p.mod === 'math', sub = m ? 'math' : '408', lst = await A.getJSON('bank/' + sub + '/' + p.year + '/index.json').catch(() => null);
        if (!Array.isArray(lst)) { miss = true; return; }
        lst.forEach((e) => {
          if (!e || typeof e !== 'object') return;
          const k = m ? String(e.id == null ? '' : e.id) : Number.isInteger(e.no) ? pad(e.no) : '';
          if (!/^[0-9A-Za-z_-]+$/.test(k)) return;
          BK[(m ? 'm' : '') + p.year + '-' + k] = { paper: (m ? 'm' : '') + p.year, mod: p.mod, year: String(p.year), base: 'bank/' + sub + '/' + p.year + '/' + k + '/', e };
        });
      }));
      if (miss) bankP = null;   // 有一年没读到：下次再补
      S.bankIds = Object.keys(BK);
      const NV = A.NV; if ($('#drawer').classList.contains('on') && !NV.alt && NV.lv === 1) A.nvShow(1, 0);   // 抽屉正停在年份那一层：补上这几年
      return true;
    })());
  }
  const isBank = (id) => !!BK[id];
  /* 题库那一条换成和 q.json 一样的样子（做题屏、成绩单、补练的 tagOf 都认）。bank: true，base 是图的文件夹。
     注意：讲解题的 q.json 自己也有 bank 字段（字符串，题库出处，如 "bank/408/2009/index.json#41"），所以一律认 q.bank === true */
  function bankQ(id) {
    const b = BK[id]; if (!b) return null;
    const e = b.e;
    if (b.mod === 'math') {
      const ch = e.type === 'choice', m = /^\s*\(?\s*([A-D])\s*\)?\s*$/.exec(String(e.answerTex || ''));
      return { type: 'math', bank: true, base: b.base, year: b.year, no: String(e.id), kind: e.type, stemTex: String(e.stemTex || ''), optsTex: Array.isArray(e.optsTex) ? e.optsTex : [],
        opts: ch ? ['A', 'B', 'C', 'D'] : [], answer: ch && m ? m[1] : null, alt: null, scan: 'q.png', sol: 'sol.png', topic: e.topic || '' };
    }
    const o = e.opts && typeof e.opts === 'object' ? e.opts : {}, key = /^[A-D]$/.test(String(e.answer || '')) ? e.answer : null;
    return { type: e.type, bank: true, base: b.base, year: b.year, no: e.no, text: { q: { stem: String(e.stem || ''), opts: o } }, opts: Object.keys(o).filter((k) => /^[A-D]$/.test(k)).sort(),
      answer: key, alt: key && e.answerUnsure === true && /^[A-D]$/.test(String(e.answerAlt || '')) && e.answerAlt !== key ? e.answerAlt : null,
      scan: e.qFix ? 'q_fix.png' : 'q.png', sol: 'sol.png', unit: e.unit || '' };
  }

  /* ---------- 题目：q.json 只取题干字段上屏；交卷前不读 answer。取不到的不缓存（断网时下次再取）。题目包的题从题库来（bankQ） ---------- */
  const QC = {};
  const lessonId = (id) => (S.entries || []).some((x) => x.id === id) || ((S.today && S.today.list) || []).includes(id);
  const qget = (id) => QC[id] || (QC[id] = (async () => {
    if (!BK[id] && !lessonId(id) && /^m?\d{4}-/.test(id)) await loadBank();   // 可能是题目包的题、题库目录还没读到：先读
    return BK[id] ? bankQ(id) : A.getJSON('questions/' + id + '/q.json');
  })().catch(() => { delete QC[id]; return null; }));

  /* ---------- 和电脑对话：GET 带 demo=1、POST 带 demo: true；回 200 且是 JSON 才算成功 ---------- */
  async function api(path, body) {
    try {
      const get = body === undefined, u = get ? path + (DEMO ? (path.includes('?') ? '&' : '?') + 'demo=1' : '') : path;
      /* 终审 4：App 存下所有 200 的 GET、断网时拿旧的回（缓存键只去掉 t=）。考试的状态每次都要电脑上最新的：带一个每次不同的 nv=，离线时 App 取不到、回 504，下面按没连上走 */
      const nv = get && path.startsWith('exam/') && !path.startsWith('exam/bank') ? '&nv=' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) : '';
      const r = await fetch(get ? u + (u.includes('?') ? '&' : '?') + 't=' + Date.now() + nv : u,
        get ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, body, DEMO ? { demo: true } : {})) });
      let data = null; try { data = await r.json(); } catch (e) {}
      return { ok: r.status === 200 && !!data && typeof data === 'object', status: r.status, data };
    } catch (e) { return { ok: false, status: 0, data: null }; }
  }
  const fields = (r) => ({ run: r.run, paper: r.paper, mod: r.mod, kind: r.kind, ids: r.ids, types: r.types, draft: r.draft, cur: r.cur, ans: r.ans, gone: r.gone || {}, saved: r.saved, created: r.created });
  const emptyPics = (r) => { const o = {}; Object.keys(r.empty || {}).forEach((id) => { o[id] = 'empty'; }); return o; };
  /* 改了一处：时刻记下、标 dirty、马上存本机，2 秒没有新改动再发电脑 */
  function touch(r) {
    r.saved = iso(); r.dirty = true; persist();
    clearTimeout(M.saveT); M.saveT = setTimeout(() => push(r), 2000);
  }
  /* 发电脑：同一份同一时间只发一个请求；正在发时又要发，记下来，前一个回来马上接着发（审查 ④） */
  const busy = new Set(), again = new Set();
  async function push(r0) {
    if (!r0 || !r0.dirty) return;
    const run = r0.run;
    if (busy.has(run)) { again.add(run); return; }
    busy.add(run);
    try { await push1(run); } finally { busy.delete(run); if (again.delete(run)) push(E.runs[run]); }
  }
  async function push1(run) {
    let r = E.runs[run]; if (!r || !r.dirty) return;
    if (r.subPending) {
      const x = await api('exam/submit', Object.assign(fields(r), { submitted: r.submitted, pics: emptyPics(r), dvOn: snapOK(), dvSkip: dvSkip(r) }));   // v10 dvOn：交卷后会把草稿页传上来；dvSkip：草稿纸上没写过的选择题（不用排队）
      if (x.ok && x.data.run === run) { adopt(x.data, true); setTimeout(() => upload(run).then(() => dvUpload(run)), 0); }
      return;
    }
    if (r.state === 'dropped') {   // 同一套卷子另有一份在做（审查 ⑦）：告诉电脑这份作废（文件留着）
      const x = await api('exam/save', { run, drop: true });
      r = E.runs[run]; if (!r) return;
      if (x.ok) { r.dirty = false; persist(); } else if (x.status === 409) { const y = await api('exam/run?run=' + encodeURIComponent(run)); if (y.ok) adopt(y.data, true); }   // 别处已经交卷：以电脑为准
      return;
    }
    if (r.state !== 'doing') {   // 交过卷的：只有"自己判"要补发
      for (const id of Object.keys(r.selfQ || {})) {
        const cur = E.runs[run], v = cur && (cur.selfQ || {})[id]; if (!v) continue;
        const x = await api('exam/self', { run, id, r: v });
        const now = E.runs[run];
        if (x.ok) { delete now.selfQ[id]; adopt(x.data, true); }
        else if (x.status === 409 || x.status === 400 || x.status === 404) { delete now.selfQ[id]; const y = await api('exam/run?run=' + encodeURIComponent(run)); if (y.ok) adopt(y.data, true); }   // 电脑上这题不能自己判了（判卷员改判过）：以电脑为准
        else return;   // 没连上：留着下次
      }
      r = E.runs[run]; if (r && !Object.keys(r.selfQ || {}).length) { r.dirty = false; persist(); }
      return;
    }
    const sent = r.saved, x = await api('exam/save', fields(r));
    r = E.runs[run]; if (!r) return;
    if (x.ok && !x.data.stale) { if (r.saved === sent) { r.dirty = false; persist(); } }
    else if (x.ok || x.status === 409) {   // stale：电脑上那份比这次发的还新（两处同时做 / 钟往回调，审查 ②）；409：电脑上已经交卷或作废了。都取电脑那份对账
      const y = await api('exam/run?run=' + encodeURIComponent(run)); if (y.ok) adopt(y.data, false);
    }
  }
  const pushAll = () => Object.values(E.runs).forEach((r) => { if (r && r.dirty) push(r); });
  /* 两份做题中的作答按题合并：每题取 t 新的那条；本机取消过（gone 的时刻比那条新）的不要 */
  function mergeAns(a, b, gone) {
    const out = {}, ks = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
    ks.forEach((k) => { const x = (a || {})[k], y = (b || {})[k], w = !x ? y : !y ? x : (y.t || '') > (x.t || '') ? y : x; if (w && !(gone && gone[k] && gone[k] >= (w.t || ''))) out[k] = w; });
    return out;
  }
  const same = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});
  const mergeGone = (a, b) => { const o = Object.assign({}, a || {}); Object.keys(b || {}).forEach((k) => { if (!o[k] || b[k] > o[k]) o[k] = b[k]; }); return o; };   // 审查 4：两边取消过的合并，每题取晚的
  /* v9 小问给分：一题得几分 {s: 得分（还定不了是 null）, f: 满分（不知道是 null）, est: 分值是估的, parts: 有小问分数}；整份 {s, f, pend: 还定不了的题数, est} */
  const half = (v) => Math.round(v * 2) / 2;
  const fmtP = (v) => (typeof v === 'number' ? String(half(v)) : '?');
  function scoreOf(r, id) {
    const x = (r.res || {})[id] || { r: 'wait' }, p = (r.pts || {})[id] || {}, ty = r.types[id];
    const f = typeof p.f === 'number' ? p.f : ty === 'choice' && r.mod !== 'math' ? 2 : null;
    if (Array.isArray(x.parts) && x.parts.length) return { s: typeof x.score === 'number' ? x.score : null, f: typeof x.full === 'number' ? x.full : f, est: !!x.est, parts: true };
    const est = !!p.est;
    if (f == null) return { s: null, f: null, est, parts: false };
    if (x.r === 'ok') return { s: f, f, est, parts: false };
    if (x.r === 'blank' || (x.r === 'no' && (ty === 'choice' || ty === 'fill' || x.by === 'self'))) return { s: 0, f, est, parts: false };   // 审查 1：整题看不清、他自判算错 → 0 分
    return { s: null, f, est, parts: false };   // 等判卷、看不清没自判、旧记录里综合题 / 解答题判错（没有小问分数）
  }
  function totalOf(r) {
    let s = 0, f = 0, pend = 0, est = false;
    r.ids.forEach((id) => { const x = scoreOf(r, id); if (x.f == null) { pend++; return; } f += x.f; if (x.s == null) pend++; else s += x.s; if (x.est) est = true; });
    return { s: half(s), f: half(f), pend, est };
  }
  const cntOf = (r) => { const c = { ok: 0, no: 0, blank: 0, unclear: 0, wait: 0 }; r.ids.forEach((id) => { const k = ((r.res || {})[id] || {}).r; if (k in c) c[k]++; }); return c; };   // 键的顺序同 exam_lib.RESULTS
  /* 电脑那份 s 和本机那份比：state 靠后的赢；都在做题中时按题合并；交了卷的以电脑为准（判卷结果在那边），本机的圈选、待补发的自判留着。
     force：s 就是这次请求的回应 */
  function adopt(s, force) {
    if (!s || typeof s !== 'object' || !s.run || !Array.isArray(s.ids)) return false;
    if (s.watcher) M.watcher = s.watcher;
    const l = E.runs[s.run], a = l ? ORDER[l.state] || 0 : -1, b = ORDER[s.state] || 0;
    if (l && a > b) { if (!force) { l.dirty = true; push(l); } return false; }   // 本机的更靠后（交了卷电脑还不知道）：发过去
    const r = Object.assign({}, s, { labels: (l && l.labels) || null, dirty: false, subPending: false });
    delete r.watcher; delete r.dup; delete r.applied; delete r.stale;
    r.ans = r.ans && typeof r.ans === 'object' ? r.ans : {}; r.res = r.res || {}; r.pics = r.pics || {};
    if (l && l.state === 'doing' && r.state === 'doing') {
      const g = mergeGone(l.gone, s.gone), m = mergeAns(l.ans, s.ans, g);   // 审查 ②⑧：按题合并，不整份盖；审查 4：gone 两边合并
      r.gone = g;
      if (!same(m, s.ans) || (l.saved || '') > (s.saved || '') || !same(g, s.gone)) {
        r.ans = m; r.cur = l.cur;
        r.saved = bump(l.saved, s.saved); r.dirty = true;   // 合出来和电脑上不一样：发回去（saved 比两边都新，不会再回 stale）
      }
    }
    if (l && l.state === 'doing' && r.state === 'dropped' && Object.keys(l.ans || {}).length) {   // 审查 5：别处把这份并掉了，本机还有没发上去的：记下来，对账后并进留下的那份
      E.orphans = E.orphans || {}; E.orphans[r.paper] = { from: r.run, ids: l.ids, ans: l.ans, gone: l.gone || {} };
    }
    if (l && r.state !== 'doing') {
      r.ids.forEach((id) => { const la = l.ans && l.ans[id]; if (la && la.sel && !(r.ans[id] && r.ans[id].sel)) r.ans[id] = Object.assign({}, r.ans[id], { ink: true, sel: la.sel }); });   // 8409 还是旧 server.py 时存不下圈选：留本机的
      if (l.empty) r.empty = l.empty;
      if (l.upBad) r.upBad = l.upBad; if (l.snapAgain) r.snapAgain = l.snapAgain;   // 终审 2：本机才有的计数（传图被拒几轮、导出空了几次）电脑那份没有：留着，不然每轮对账都清零、永远到不了两次
      if (l.subPg) r.subPg = l.subPg;   // v7：交卷时导出的是哪一页（只在本机）
      r.ids.forEach((id) => { const la = l.ans && l.ans[id], ra = r.ans[id]; if (la && la.sel && la.sel.pg && ra && ra.sel && !ra.sel.pg && ra.sel.t === la.sel.t) ra.sel = Object.assign({}, ra.sel, { pg: la.sel.pg }); if (la && la.pg && ra && !ra.pg && ra.t === la.t) r.ans[id] = Object.assign({}, ra, { pg: la.pg }); });   // v7：电脑还是旧 exam_lib（不存 pg）：留本机的
      const q = Object.assign({}, l.selfQ || {});
      Object.keys(q).forEach((id) => {
        const x = r.res[id] || {};
        if (x.by === 'self' && (x.self || x.r) === q[id]) delete q[id];   // 审查 2：有小问的 r 可能因别的问扣分是 no，比他点的那个
        else if (x.r === 'unclear' || x.by === 'self') r.res[id] = l.res[id];
        else delete q[id];   // 判卷员改判过：以电脑为准
      });
      if (Object.keys(q).length) { r.selfQ = q; r.dirty = true; }
    }
    E.runs[s.run] = r; persist();
    if (M.run && M.run.run === r.run) {
      if (r.state === 'doing') { const i = M.run.cur; M.run = r; r.cur = i; if (E.cur) E.cur.i = i; paintHead(); strip(); show(i); }   // 审查 ⑦：换成电脑那份就整屏重画、停在原题
      else if (r.state === 'dropped') { M.run = null; reconcile(r.paper).then(() => { const k = doingOf(r.paper); if (k && S.exam && !M.card) enter(k, k.cur || 0); else if (S.exam && !M.run && !M.card) exit0(); }); }
      else { M.run = null; openCard(r); }
    }
    if (M.card && M.card.run === r.run) { M.card = r; if (S.exam) paintCard(); }
    applyRes(r);
    if (r.dirty) push(r);
    return true;
  }
  /* 开机、抽屉打开时：电脑上的作答汇总和本机对一遍 */
  async function reconcile(paper) {
    const x = await api('exam/runs' + (paper ? '?paper=' + encodeURIComponent(paper) : ''));
    if (!x.ok || !Array.isArray(x.data.runs)) { pushAll(); return false; }
    const seen = new Set(), latest = {};
    let ch = false;
    for (const s of x.data.runs) {
      seen.add(s.run);
      const l = E.runs[s.run], first = !latest[s.paper] && s.state !== 'doing' && s.state !== 'dropped'; if (first) latest[s.paper] = s.run;
      let want = false;
      if (!l) want = s.state === 'doing' || first;   // 本机没有的：只取做题中的和每套卷子最新交的那份（更早的电脑上留着，不取回来）
      else {
        const a = ORDER[l.state] || 0, b = ORDER[s.state] || 0;
        if (b > a || (a === b && s.state === 'doing' && (s.saved || '') > (l.saved || ''))) want = true;
        else if (a === b && s.state !== 'doing' && s.state !== 'dropped' && !l.subPending && !Object.keys(l.selfQ || {}).length
          && (!same(s.cnt, cntOf(l)) || (s.picsMissing || 0) !== needPic(l).length || (s.rev || 0) !== (l.rev || 0))) want = true;   // 判卷员写回了、别处自己判了、别处传了图；审查 11：改判总数不变也看 rev
        else if (a > b || (a === b && (l.saved || '') > (s.saved || '')) || l.dirty) { l.dirty = true; push(l); }
      }
      if (want) { const y = await api('exam/run?run=' + encodeURIComponent(s.run)); if (y.ok && adopt(y.data, false)) ch = true; }
    }
    Object.values(E.runs).forEach((r) => { if (r && (!paper || r.paper === paper) && !seen.has(r.run) && (r.dirty || r.state === 'doing' || r.subPending)) { r.dirty = true; push(r); } });   // 电脑上没有的：补发
    if (oneDoing(paper)) ch = true;
    if (takeOrphan(paper)) ch = true;
    prune();
    return ch;
  }
  /* 审查 5：被并掉的那份本机写过的，按题并进这套卷子现在做题中的那份（题目一样才并）；没有做题中的了（已经交了）就算了 */
  function takeOrphan(paper) {
    const O = E.orphans || {}; let ch = false;
    Object.keys(O).forEach((p) => {
      if (paper && p !== paper) return;
      const o = O[p], k = doingOf(p); delete O[p];
      if (!o || !k || k.run === o.from || !same(o.ids, k.ids)) return;
      const g = mergeGone(k.gone, o.gone), m = mergeAns(k.ans, o.ans, g);
      if (same(m, k.ans)) return;
      k.ans = m; k.gone = g; k.saved = bump(k.saved); k.dirty = true; ch = true; push(k);
      if (M.run === k) { paintStrip(); paintSel(); paintMk(); }
    });
    persist();
    return ch;
  }
  /* 同一套卷子只认一份做题中（审查 ⑦）：两台设备 / 断网时各开了一份，留最近改过的那份；另一份题目一样就按题并进去，再标 dropped（电脑上文件留着） */
  function oneDoing(paper) {
    const byP = {}; let ch = false;
    Object.values(E.runs).forEach((r) => { if (r && r.state === 'doing' && (!paper || r.paper === paper)) (byP[r.paper] = byP[r.paper] || []).push(r); });
    Object.values(byP).forEach((list) => {
      if (list.length < 2) return;
      list.sort((a, b) => ((a.saved || '') < (b.saved || '') ? 1 : (a.saved || '') > (b.saved || '') ? -1 : a.run < b.run ? 1 : -1));
      const keep = list[0];
      list.slice(1).forEach((o) => {
        if (same(o.ids, keep.ids)) { keep.ans = mergeAns(keep.ans, o.ans, keep.gone); keep.saved = bump(keep.saved, o.saved); keep.dirty = true; }
        o.state = 'dropped'; o.dirty = true; ch = true;
        if (M.run && M.run.run === o.run) { M.run = null; if (S.exam && !M.card) enter(keep, keep.cur || 0); }
        if (E.cur && E.cur.run === o.run) E.cur = { run: keep.run, i: keep.cur || 0 };
      });
      persist(); list.forEach((r) => push(r));
      if (M.run && M.run.run === keep.run) { paintHead(); strip(); show(keep.cur || 0); }
    });
    return ch;
  }
  /* 本机只留（审查 ①）：做题中的、还有改动没发的、交了没判完的、每套卷子最新交的那一份；更早判完的删本机副本（电脑上一直都在，
     并进作答记录的签名在 E.ap 里留着）。抽屉的「成绩单」开的就是每套卷子最新交的那份，所以入口一直在 */
  function prune() {
    const top = {};
    Object.values(E.runs).forEach((r) => { if (r && r.state !== 'doing' && live(r) && (!top[r.paper] || r.run > top[r.paper])) top[r.paper] = r.run; });
    Object.values(E.runs).forEach((r) => {
      if (!r || r.dirty || r.subPending || top[r.paper] === r.run || (M.card && M.card.run === r.run) || (M.run && M.run.run === r.run)) return;
      if (r.state === 'graded' || r.state === 'dropped') delete E.runs[r.run];
    });
    persist();
  }

  /* ---------- 判完的结果并进本机作答记录（方案 4.4；电脑那份服务端已写，这里不发 /answer） ---------- */
  function recOf(r, id, x, old) {
    const ch = r.types[id] === 'choice' ? ((r.ans || {})[id] || {}).choice || null : null;
    const o = { choice: x.r === 'ok' || x.r === 'no' ? ch : null, correct: x.r === 'ok' };
    if (x.r === 'blank') Object.assign(o, { skip: true, blank: true });
    if (x.r === 'unclear') o.unclear = true;
    if (x.by === 'self') o.self = true;
    if (old && old.fin === true) o.fin = true;
    return Object.assign(o, { t: r.submitted, date: r.day || A.today(), exam: r.run });   // 审查 6：交卷那天
  }
  const sigOf = (x) => x.r + '|' + (x.by || '') + '|' + (x.t || '');   // 结果变了（判卷员改判、自己判）签名就变，再并一次
  function applyRes(r) {
    if (!r || r.state === 'doing' || !live(r) || r.subPending || !r.submitted) return;
    const ap = apOf(r.run); let ch = false;
    r.ids.forEach((id) => {
      const x = (r.res || {})[id]; if (!x || !DONE.includes(x.r) || ap[id] === sigOf(x)) return;
      const bag = DEMO ? OV : S.ans, old = bag[id], day = r.day || A.today();
      const od = old ? (DEMO && !old.date ? day : old.date || '') : '';
      const newer = old && (od > day || (od === day && (old.t || '') > r.submitted));   // 审查 6：日期 + 时刻比，本机那条比这次交卷还新：不盖
      if (!newer) bag[id] = recOf(r, id, x, old && od === day ? old : null);
      ap[id] = sigOf(x); ch = true;
    });
    if (!ch) return;
    persist(); if (DEMO) store(LSA, OV); else store('b2answers', S.ans);
  }

  /* ---------- 入口条（抽屉卷子那一层） ---------- */
  function bar(mod, year, ids) {
    if (S.quiet || !ids || !ids.length) return '';
    const paper = paperOf(mod, year); if (!PAPER.test(paper)) return '';
    const d = doingOf(paper), c = cardOf(paper);
    const b = (a, cls, inner, run) => `<button class="exbtn${cls ? ' ' + cls : ''}" data-a="${a}" data-p="${esc(paper)}"${run ? ` data-run="${esc(run)}"` : ''}>${inner}</button>`;
    let h = '';
    if (d) h += b('resume', 'go', `<b>${esc(U('ui.exam.resume'))}</b><span>· ${nAns(d)}/${d.ids.length}</span><small>${esc(kindName(d))}</small>`, d.run);
    else {
      h += b('full', 'go', `<b>${esc(U('ui.exam.full'))}</b>`);
      const n = ids.filter(wrong).length; if (n) h += b('redo', '', `<b>${esc(U('ui.exam.redo'))}</b><span>· ${n}</span>`);
    }
    if (c && !d) { const w = hasWait(c);   // 审查 13：有做题中的那份时不出上一份的成绩单（免得做题时看到答案）
       h += b('card', w ? 'wait' : '', `<b>${esc(U('ui.exam.card'))}</b>${w ? `<i class="exdot" role="img" aria-label="${esc(U('ui.exam.cardWait'))}"></i>` : ''}`, c.run); }
    return `<div class="exbar">${h}</div>`;
  }
  function click(btn) {
    const a = btn.dataset.a, paper = btn.dataset.p;
    if (a === 'resume' || a === 'card') {
      const r = E.runs[btn.dataset.run]; if (!r) return;
      A.closeAll();
      if (a === 'resume' && r.state === 'doing') enter(r, r.cur || 0); else openCard(r);
      return;
    }
    start(paper, a === 'redo' ? 'redo' : 'full');
  }
  /* 抽屉打开时：和电脑对一遍这张卷子（换了设备、别处交了卷），有变化就重画这一层 */
  let dwOn = false;
  new MutationObserver(() => {
    const on = $('#drawer').classList.contains('on'), was = dwOn; dwOn = on;
    if (!on || was || S.quiet) return;
    reconcile().then((ch) => { const NV = A.NV; if (ch && $('#drawer').classList.contains('on') && !NV.alt && NV.lv >= 2) A.nvShow(NV.lv, 0); });
  }).observe($('#drawer'), { attributes: true, attributeFilter: ['class'] });

  /* ---------- 开始、接着做、退出 ---------- */
  function stamp() { const d = new Date(); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()); }
  async function start(paper, kind, only) {
    if (!PAPER.test(paper) || M.starting) return;
    const old = doingOf(paper); if (old) { A.closeAll(); enter(old, old.cur || 0); return; }   // 同一套卷子同一时间只有一份做题中的
    M.starting = true;
    try {
      const mod = paper.startsWith('m') ? 'math' : 'exam', year = yearOfPaper(paper);
      let ids, types = {};
      if (only) { ids = only.ids; types = only.types; }
      else {
        if (S.mod !== mod) return;
        await A.kindsOf(year);
        ids = A.pool().filter((id) => A.yearOf(id) === year && !S.missing.has(id));
        if (kind === 'redo') ids = ids.filter(wrong);
        if (ids.some((id) => !A.typeOf(id))) { A.toast(U('ui.exam.noTypes')); return; }   // 审查 ⑥：题型没取到（断网）不开考，免得选择题被当成填空题定死
        ids.forEach((id) => { types[id] = mod === 'exam' ? A.typeOf(id) : ({ choice: 'choice', fill: 'fill', solve: 'solve' })[A.typeOf(id)] || 'solve'; });
      }
      if (!ids.length) return;
      ids = ids.slice(0, 80);
      let ts = stamp(); while (E.runs[ts + '_' + paper]) { await new Promise((r) => setTimeout(r, 300)); ts = stamp(); }
      const now = iso(), labels = {}; ids.forEach((id) => { labels[id] = labelOf(mod, id); });
      const r = { v: 1, run: ts + '_' + paper, paper, mod, kind, ids, types, draft: DP + ts.slice(2, 8) + ts.slice(9), state: 'doing', created: now, saved: now,
        submitted: null, graded: null, cur: 0, ans: {}, pics: {}, res: {}, claim: null, synced: {}, labels, dirty: true, subPending: false };
      E.runs[r.run] = r; persist();
      A.closeAll(); enter(r, 0); push(r);
    } finally { M.starting = false; }
  }
  function cover() {   // 叠上考试这一层：补练先退，记下进来之前停在哪
    if (S.mock && Kit.mock) { M.inMock = false; Kit.mock.leave(); }   // 从成绩单进的补练也一样退（inMock 清掉：退出时不再回成绩单）
    solClose();
    if (!S.exam && !S.review) M.entry = null;   // 从讲解页（不是成绩单点进去的那页）进来：以现在这一页为准，不用上回留下的
    if (!S.exam && !M.entry) M.entry = { id: S.id, mod: S.mod, at: S.gate || !S.P ? null : S.P.index };
    S.exam = true; $('#app').classList.add('exam');
  }
  function enter(r, i) {
    if (Kit.draft && Kit.draft.D.open) Kit.draft.close();   // 讲解的草稿纸先收起（存盘）
    cover(); stopPoll();
    $('#app').classList.remove('card'); M.card = null; M.run = r; M.qid = null; M.snaps = null;
    E.cur = { run: r.run, i }; persist();
    r.ids.forEach(qget);   // 先把题都取下来：断网交卷时本机也能判选择题
    paintHead(); strip(); show(i);
  }
  function uncover() {
    S.exam = false; $('#app').classList.remove('exam', 'card');
    const en = M.entry; M.entry = null;
    if (en && en.id && (S.id !== en.id || S.review)) A.tryOpen(en.id, en.at != null ? { at: en.at } : {});   // 从成绩单进过讲解：回到进考试之前那道题那一步
    else if (en && !en.id && (S.id || S.review)) A.showEmpty(en.mod || S.mod);   // 审查 ⑤：从空讲解页进来的，回到空状态（清 S.review）
    else if (S.def) { A.paintTag(); A.fitRail(); }
    if (S.pendPush) { const id = S.pendPush; S.pendPush = null; A.open(id, { fresh: true }).catch(() => {}); }
  }
  function exit0() { sheet(false); S.draftKey = null; M.run = null; M.qid = null; M.snaps = null; E.cur = null; persist(); hideSure(); markClose(); uncover(); }
  function exit() {
    const r = M.run; if (!r) return;
    if (Kit.draft && Kit.draft.D.open) Kit.draft.close();
    leaveQ(); markClose(); sheet(false); S.draftKey = null; M.run = null; M.qid = null; M.snaps = null;
    E.cur = null; persist(); if (r.dirty) { clearTimeout(M.saveT); push(r); }
    hideSure(); uncover();
  }

  /* ---------- 做题屏 ---------- */
  const stemEl = $('#exStem'), optsEl = $('#exOpts'), scanEl = $('#exScan'), hintEl = $('#exHint'), stripEl = $('#exStrip'), img = $('#exImg'), mkBtn = $('#exMk');
  function paintHead() {
    const r = M.run || M.card; if (!r) return;
    $('#exName').innerHTML = `<b>${esc(paperName(r))}</b><small>${esc(kindName(r))}</small>`;
    $('#exPos').textContent = M.run ? (r.cur + 1) + ' / ' + r.ids.length : '';
    $('#exX').setAttribute('aria-label', U(M.card ? 'ui.close' : 'ui.exam.exit'));
  }
  function strip() {
    const r = M.run; let h = '', prev = null;
    r.ids.forEach((id, k) => {
      const subj = r.types[id] !== 'choice';
      if (prev === false && subj) h += '<i class="exgap"></i>';   // 选择题和主观题之间空一点
      prev = subj;
      h += `<button class="exn" data-i="${k}">${esc(lab(r, id))}</button>`;
    });
    stripEl.innerHTML = h; paintStrip();
  }
  /* v12 答题卡：on 打开 / 收起（#app.exsheet；只在做题屏时看得见） */
  const sheetEl = $('#exSheet');
  function sheet(on) {
    on = !!on && !!M.run && !(Kit.draft && Kit.draft.D && Kit.draft.D.open);   // v13：纸开着时不升起
    sheetEl.classList.toggle('on', on); $('#app').classList.toggle('exsheet', on);
    $('#exCardBtn').setAttribute('aria-expanded', String(on));
  }
  /* v13：纸一打开就收起答题卡（draft.js 在 exam.js 后面才建 #draft，等页面读完再盯） */
  const watchDraft = () => { const d = document.getElementById('draft'); if (!d) return false;
    new MutationObserver(() => { if (d.classList.contains('on') && sheetEl.classList.contains('on')) sheet(false); }).observe(d, { attributes: true, attributeFilter: ['class'] }); return true; };
  if (!watchDraft()) document.addEventListener('DOMContentLoaded', () => setTimeout(watchDraft));   // draft.js 也是 DOMContentLoaded 时才挂 #draft，晚一拍再找
  function paintStrip() {
    const r = M.run; if (!r) return;
    stripEl.querySelectorAll('.exn').forEach((b) => {
      const k = +b.dataset.i, id = r.ids[k], a = r.ans[id];
      b.classList.toggle('done', isAns(r, id)); b.classList.toggle('mk', !!(a && a.sel));   // 主观题：圈了 .mk，没圈有字 .done，空的空心
      b.classList.toggle('cur', k === r.cur); b.setAttribute('aria-current', k === r.cur ? 'true' : 'false');
    });
    const last = r.cur >= r.ids.length - 1;
    $('#exPrev').disabled = r.cur <= 0; $('#exNext').disabled = false;
    $('#exNext').textContent = U(last ? 'ui.exam.submit' : 'ui.exam.next'); $('#exNext').classList.toggle('last', last);   // 最后一题：字换成"交卷"，点了升起答题卡
    $('#exPos').textContent = $('#exBarPos').textContent = (r.cur + 1) + ' / ' + r.ids.length;
  }
  /* 草稿图的像素：纸面范围 p 按导出的规矩（最长边 ≤ max、最多放大 3 倍）算（同 draft.js v13 / App 的 snapRender） */
  const dims = (p, max) => { const w0 = p[2] - p[0], h0 = p[3] - p[1], s = Math.min(max / Math.max(w0, h0), 3); return [Math.max(1, Math.min(max, Math.round(w0 * s))), Math.max(1, Math.min(max, Math.round(h0 * s)))]; };
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  /* 圈完又往框外写、草稿图的范围变了：按纸面坐标把圈的位置换算到新图上（只有这份纸是当前载入的才知道范围） */
  /* 圈的位置从纸面范围 p0 的图换算到 p1 的图；圈的那块整个出了新范围（擦掉了）返回 null */
  function remap(s, p0, p1, wh) {
    const W0 = p0[2] - p0[0], H0 = p0[3] - p0[1], W1 = p1[2] - p1[0], H1 = p1[3] - p1[1], cl = (v) => Math.max(0, Math.min(1, v));
    const X0 = p0[0] + s.x * W0, Y0 = p0[1] + s.y * H0, nx = cl((X0 - p1[0]) / W1), ny = cl((Y0 - p1[1]) / H1);
    const nx1 = cl((X0 + s.w * W0 - p1[0]) / W1), ny1 = cl((Y0 + s.h * H0 - p1[1]) / H1);
    if (nx1 - nx < 0.005 || ny1 - ny < 0.005) return null;
    const [iw, ih] = wh || dims(p1, MAXPX);
    return Object.assign({}, s, { x: r4(nx), y: r4(ny), w: r4(nx1 - nx), h: r4(ny1 - ny), iw, ih, pr: p1.map((v) => Math.round(v * 100) / 100) });
  }
  function fixSel(r, id) {
    const a = r.ans[id]; if (!a || !a.sel || !Kit.draft || !Kit.draft.snapBox) return;
    if (a.sel.pp) return;   // v14：记的是纸面坐标，范围怎么变都不用换算
    const key = selPg(r, id, a.sel);   // v7：圈在哪一页就看哪一页
    if (a.sel.pr && Kit.draft.snapFit && Kit.draft.snapFit(key) === 'big') {   // 审查 1：圈完又写得太长（导出只取看得见的那块）：去掉 pr，交卷走整张
      const t = iso(), s = Object.assign({}, a.sel, { t }); delete s.pr;
      if (exact()) s.pp = ppOf(a.sel);   // v14：精确后端按 pr 换成纸面坐标留着，交卷按它重导
      r.ans[id] = Object.assign({}, a, { sel: s, t }); touch(r); return;
    }
    if (!a.sel.pr) return;
    const p1 = Kit.draft.snapBox(key), s = a.sel, p0 = s.pr; if (!p1) return;
    if (p1.every((v, k) => Math.abs(v - p0[k]) < 0.5)) return;
    const n = remap(s, p0, p1); if (!n) return;   // 圈的那块整个擦掉了：原样留着，交卷时对不上就交整张
    const t = iso(); n.t = t; r.ans[id] = Object.assign({}, a, { sel: n, t });   // 审查 9：圈选变了 t 也换新
    touch(r);
  }
  /* 离开一道主观题：这一题的草稿纸开过、留下了笔迹就记 ink（题号条、交卷确认的估计用；准的以交卷时导出为准）；圈过的按新范围换算 */
  function leaveQ() {
    const r = M.run, id = M.qid; if (!r || !id || r.types[id] === 'choice' || !Kit.draft || !Kit.draft.hasInk) return;
    fixSel(r, id);
    const ink = inkOf(r, id); if (ink == null) return;   // v7：这次作答这道题有一页有字就算有
    const had = !!(r.ans[id] && r.ans[id].ink);
    if (ink && !had) { r.ans[id] = { ink: true, t: iso() }; touch(r); }
    else if (!ink && had && !r.ans[id].sel) { delete r.ans[id]; (r.gone = r.gone || {})[id] = iso(); touch(r); }
  }
  const snapOK = () => !!(Kit.draft && Kit.draft.snap && Kit.draft.canSnap && Kit.draft.canSnap());
  function paintMk() {
    const r = M.run, id = M.qid, subj = !!(r && id && r.types[id] !== 'choice');
    mkBtn.hidden = !subj || !snapOK(); if (mkBtn.hidden) return;
    const on = !!((r.ans[id] || {}).sel);
    mkBtn.classList.toggle('on', on);
    mkBtn.querySelector('span').textContent = U(on ? 'ui.exam.marked' : 'ui.exam.mark');
  }
  async function show(i) {
    const r = M.run; if (!r) return;
    i = Math.max(0, Math.min(r.ids.length - 1, i | 0));
    if (M.qid) leaveQ();
    const moved = r.cur !== i; r.cur = i; if (E.cur) E.cur.i = i;
    if (moved) touch(r); else persist();
    const id = r.ids[i], ty = r.types[id], tok = ++M.tok;
    M.qid = id; S.draftKey = r.draft + '-' + id;   // 草稿纸：这次作答这一题的那份（kit/draft.js 的 keyNow）
    paintStrip(); paintMk();
    let qb = 'questions/' + id + '/';
    const subj = ty !== 'choice';
    stemEl.innerHTML = ''; optsEl.innerHTML = ''; scanEl.innerHTML = ''; stemEl.className = 'estem'; optsEl.className = 'eopts'; scanEl.classList.remove('raw');
    $('#erail').classList.toggle('big', ty === 'big'); hintEl.hidden = !subj;
    pic(qb, null);
    const q = await qget(id); if (tok !== M.tok) return;
    if (!q) { stemEl.textContent = lab(r, id); return; }
    qb = q.base || qb;   // 题目包的题：图在题库里这道的文件夹
    pic(qb, q);
    if (q.type === 'math') { await Kit.math.ready(); if (tok !== M.tok) return; Kit.math.rail(q, stemEl, optsEl); }
    else if (ty === 'big' && q.bank !== true) { scanEl.innerHTML = `<img src="${esc(qb + (q.scanRail || q.scan || 'q.png'))}" alt="" draggable="false">`; scanEl.classList.toggle('raw', !q.scanRail); }
    else {   // 选择题；题目包的综合题也走这里（没有窄长图，左栏放题库抄的题干字，原卷看右边）
      const t = (q.text && q.text.q) || {}, opts = Array.isArray(q.opts) ? q.opts : [];
      const st = q.bank === true ? String(t.stem || '').replace(/^\s*\d{1,2}\s*[.．、]\s*/, '') : String(t.stem || '');   // 题库的题干有的自带"43."：去掉，下面统一加
      stemEl.innerHTML = Array.isArray(q.stemFig) && q.stemFig.length ? A.stemWithFigs(q.no, st, q.stemFig, qb) : A.sup(q.no + '. ' + st);
      stemEl.classList.add('pre'); stemEl.classList.toggle('code', (st.match(/\n/g) || []).length >= 4 && /[{};]/.test(st));
      const tx = (k) => String((t.opts || {})[k] || '');
      optsEl.innerHTML = opts.map((k) => `<button class="opt${tx(k).trim() ? '' : ' noText'}" data-k="${k}"><b>${k}</b><span class="t">${A.sup(tx(k))}</span><span class="mk"></span></button>`).join('');
      optsEl.classList.toggle('imgs', opts.length > 0 && opts.every((k) => !tx(k).trim()));
    }
    stemEl.scrollTop = 0; scanEl.scrollTop = 0; paintSel();
  }
  function paintSel() {
    const r = M.run; if (!r) return; const a = r.ans[M.qid] || {};
    optsEl.querySelectorAll('.opt').forEach((b) => { const on = a.choice === b.dataset.k; b.classList.toggle('sel', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  optsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.opt'), r = M.run; if (!b || !r || r.types[M.qid] !== 'choice') return;
    const a = r.ans[M.qid];
    if (a && a.choice === b.dataset.k) { delete r.ans[M.qid]; (r.gone = r.gone || {})[M.qid] = iso(); }   // 再点同一个 = 取消（记下取消的时刻，两份合并时不让旧的那条回来）
    else r.ans[M.qid] = { choice: b.dataset.k, t: iso() };
    touch(r); paintSel(); paintStrip();
  });
  stemEl.addEventListener('click', (e) => { const f = e.target.closest && e.target.closest('.sfig'); if (f) A.sheet([f.dataset.f]); });   // 题干里的小图：放大看这一张
  stripEl.addEventListener('click', (e) => { const b = e.target.closest('.exn'); if (b && M.run) { show(+b.dataset.i); sheet(false); } });   // 答题卡：跳过去并收起
  $('#exPrev').onclick = () => { if (M.run && M.run.cur > 0) show(M.run.cur - 1); };
  $('#exNext').onclick = () => { const r = M.run; if (!r) return; if (r.cur >= r.ids.length - 1) sheet(true); else show(r.cur + 1); };   // 最后一题：升起答题卡（交卷在里面）
  $('#exCardBtn').onclick = () => sheet(!sheetEl.classList.contains('on'));
  $('#exSheetScrim').addEventListener('click', () => sheet(false));
  $('#exX').onclick = () => (M.card ? closeCard() : exit());
  const onTop = () => ['#exSure', '#sheet', '#exMark', '#exSnap', '#exSol'].some((k) => $(k).classList.contains('on'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mkEl.classList.contains('on')) { markClose(); return; }
    if (e.key === 'Escape' && $('#exSol').classList.contains('on')) { solClose(); return; }
    if (e.key === 'Escape' && sheetEl.classList.contains('on') && !onTop()) { sheet(false); return; }
    if (!S.exam || !M.run || onTop() || (e.target.closest && e.target.closest('textarea, input, [contenteditable]'))) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); show(M.run.cur + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); show(M.run.cur - 1); }
  });
  addEventListener('pagehide', () => { if (M.run) { leaveQ(); persist(); } });
  /* 圈选浮层、整理遮罩开着时 Apple Pencil 双击不开草稿纸（draft.js 后加载，window 上的监听排在这条后面） */
  addEventListener('b2-pencil-doubletap', (e) => { if (['#exMark', '#exSnap', '#exSure'].some((k) => $(k).classList.contains('on')) || $('#exSol.on:not(.ink)')) e.stopImmediatePropagation(); });   // 审查 2：确认框开着时也拦；v6：成绩单点开的看图层（.ink）不拦

  /* ---------- 右边原卷图：q_dark.png，没有就 q.png 压暗；点一下放大 / 还原，双指缩放（照 kit/mock.js 的看图手势） ---------- */
  const view = $('#exView'), pg = $('#exPg');
  function pic(qb, q) {
    unzoom(); pg.scrollTop = 0; img.onload = img.onerror = null;
    if (!q) { img.removeAttribute('src'); img.classList.remove('dim'); return; }
    img.classList.remove('dim');
    img.onload = () => img.style.setProperty('--nw', img.naturalWidth + 'px');
    /* 题目包（阶段 C）：408 只有白底原卷（q.png / 补过漏印的 q_fix.png），夜里反色；数学白天直接用白底 q.png，夜里用 q_dark.png（下面那条路） */
    if (q.bank === true && (q.type !== 'math' || document.documentElement.dataset.theme === 'day')) { img.classList.add('dim'); img.src = qb + q.scan; return; }
    img.onerror = () => { img.onerror = null; img.classList.add('dim'); img.src = qb + (q.scan || 'q.png'); };
    img.src = qb + 'q_dark.png';
  }
  let Z = 1;
  function zoomTo(z, x, y) {
    z = Math.max(1, Math.min(4, z));
    const r = pg.getBoundingClientRect(), ox = x - r.left, oy = y - r.top;
    const fx = (pg.scrollLeft + ox - img.offsetLeft) / (img.offsetWidth || 1), fy = (pg.scrollTop + oy - img.offsetTop) / (img.offsetHeight || 1);
    Z = z; pg.style.setProperty('--z', z); view.classList.toggle('zoomed', z > 1.01);
    pg.scrollLeft = img.offsetLeft + fx * img.offsetWidth - ox; pg.scrollTop = img.offsetTop + fy * img.offsetHeight - oy;
  }
  function unzoom() { Z = 1; view.classList.remove('zoomed'); pg.style.removeProperty('--z'); }
  let tp = null;
  pg.addEventListener('pointerdown', (e) => { tp = tp ? Object.assign(tp, { multi: true }) : { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
  pg.addEventListener('pointerup', (e) => {
    const T = tp; tp = null; if (!T || T.multi || T.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - T.x, e.clientY - T.y) > 10 || performance.now() - T.t > 300) return;
    zoomTo(Z > 1.01 ? 1 : 2.2, e.clientX, e.clientY);
  });
  pg.addEventListener('pointercancel', () => { tp = null; });
  let pin = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  pg.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { pin = { d: dist(e.touches), z: Z }; tp = null; } }, { passive: true });
  pg.addEventListener('touchmove', (e) => { if (!pin || e.touches.length !== 2) return; e.preventDefault(); const [x, y] = mid(e.touches); zoomTo(pin.z * dist(e.touches) / (pin.d || 1), x, y); }, { passive: false });
  pg.addEventListener('touchend', (e) => { if (e.touches.length < 2) { pin = null; if (Z < 1.05) unzoom(); } });

  /* ---------- 草稿图：导出、判空、裁圈选（阶段 B） ---------- */
  const NATIVE = () => !!(window.B2Native && window.B2Native.ink);
  /* v14 长纸分块：精确后端（浏览器 / App 1.10）才做；导出结果 x 是不是长纸（bounds 留边后超过 2000，或只取了看得见的那块） */
  const exact = () => !!(Kit.draft && Kit.draft.tileable && Kit.draft.tileable());
  const longX = (x) => exact() && !!x && (x.part === true || (!!Kit.draft.longOf && Kit.draft.longOf(x.bounds)));
  const TILE_PX = 1.25, SNAP_TILE = 2000, SNAP_CAP = 120000;   // 圈的那块重导的比例（同分块）；交卷整理每块加的预算、总预算上限
  const r2 = (v) => Math.round(v * 100) / 100;
  /* 圈选的纸面坐标：有 pp 就是它；只有 pr（短纸圈的）按比例换算 */
  const ppOf = (s) => (Array.isArray(s.pp) && s.pp.length === 4 ? s.pp.slice() : Array.isArray(s.pr) && s.pr.length === 4
    ? [s.pr[0] + s.x * (s.pr[2] - s.pr[0]), s.pr[1] + s.y * (s.pr[3] - s.pr[1]), s.pr[0] + (s.x + s.w) * (s.pr[2] - s.pr[0]), s.pr[1] + (s.y + s.h) * (s.pr[3] - s.pr[1])].map(r2) : null);
  /* 分块结果 → 要传的那一份：总览当主图，tiles 另传（先分块后总览） */
  function tiledPic(t, pg, lost) {
    return { data: t.over.data, w: t.over.w, h: t.over.h, crop: null, lost: !!lost, part: false, pg, tiles: t.tiles.map((k) => ({ i: k.i, data: k.data, w: k.w, h: k.h, box: k.box })), squeezed: !!t.squeezed || undefined };
  }
  /* 导出一题的草稿纸：{ok, data, w, h} / {ok: false, why: 'empty' | 'error'}。导不出再试一次；
     浏览器里 snap 读不到电脑上那份时也回 empty（断网），所以 empty 要 /draft 取得到才算数，取不到按导不出（App 里读的是本机存的，empty 就是空） */
  const SNAP_ONE = 12000, SNAP_ALL = 40000, UP_ALL = 60000;   // 审查 8：一题最多等、交卷前整理总共最多等、后台补传一轮最多多久
  const wait = (ms, v) => new Promise((res) => setTimeout(() => res(v), ms));
  async function snapQ(r, id, max, pg) {
    const key = pg || baseKey(r, id);   // v7：导哪一页（不给 = 第一页）
    const once = () => Promise.race([Kit.draft.snap(key, { max: max || MAXPX }), wait(SNAP_ONE, { ok: false, why: 'error', slow: true })]);
    let x = await once();
    if (!x.ok && x.why !== 'empty' && !x.slow) x = await once();   // 导不出再试一次；等满 12 秒没回音的不再等第二遍
    if (!x.ok && x.why === 'empty' && NATIVE()) {   // 审查 3：App 说空，可这题记过有字 / 圈过：再要一次，还是空按导不出（不记没做、不删圈选）
      const a = (r.ans || {})[id] || {}, ink = Kit.draft.hasInk ? Kit.draft.hasInk(key) : null;
      const ps = pagesOf(r, id), pi = ps.find((x) => x.k === key);   // v7：好几页时只认"这一页记过有字 / 圈在这一页"
      const said = (pi && pi.ink === true) || (ps.length <= 1 && (a.sel || a.ink)) || (!!a.sel && selPg(r, id, a.sel) === key) || (!a.sel && a.pg === key);
      if (said && ink !== false) { x = await once(); if (!x.ok && x.why === 'empty') return { ok: false, why: 'error', again: true }; }   // 终审 2：App 存下的范围是空的（他清了纸）就信它是空的
    }
    if (!x.ok && x.why === 'empty' && !NATIVE() && !(Kit.draft.D.id === key && Kit.draft.D.doc && !Kit.draft.D.doc.ph)) {
      const ok = await fetch('draft?id=' + encodeURIComponent(key) + '&t=' + Date.now()).then((y) => y.ok || y.status === 404, () => false);   // 404 = 电脑上没有这份（本机那份就是全部）
      if (!ok) return { ok: false, why: 'error' };
    }
    return x;
  }
  /* v7：交卷要导哪一页——圈过的：圈的那页；交卷时已经定了的（r.subPg）：那页；否则这次作答最后写过字的那页，导出是空的再往前找，都空才算空。回的结果带 pg */
  async function snapPick(r, id, max) {
    const base = baseKey(r, id), a = (r.ans || {})[id] || {};
    const pic = (r.pics || {})[id], fixed = (pic && typeof pic.pg === 'string' ? pic.pg : null) || (r.subPg || {})[id] || (a.sel ? selPg(r, id, a.sel) : null) || null;
    if (fixed) return Object.assign({}, await snapQ(r, id, max, fixed), { pg: fixed });
    let tried = null;
    if (a.pg) {   // v7.1：整张交时看的那页先导；复核：它导出是空的（擦光了）就退回下面的普通挑法，不记没做
      const x = await snapQ(r, id, max, a.pg);
      if (x.ok || x.why !== 'empty') return Object.assign({}, x, { pg: a.pg });
      tried = a.pg;
    }
    const ps = Kit.draft && Kit.draft.pagesAsync ? await Kit.draft.pagesAsync(base) : [{ k: base, n: 1, w: 0 }];
    const order = ps.filter((p) => p.k !== tried && (p.k === base || p.ink !== false)).sort((p, q) => (q.w || 0) - (p.w || 0) || q.n - p.n);   // 最后写过的在前
    let last = null;
    for (const p of order) {
      const x = await snapQ(r, id, max, p.k);
      if (x.ok || x.why !== 'empty') return Object.assign({}, x, { pg: p.k });   // 导出来了 / 导不出：就这页
      last = x;
    }
    return last || { ok: false, why: 'empty' };
  }
  /* 终审 2：again 记一次；返回累计几次 */
  function againN(r, id) { const n = ((r.snapAgain = r.snapAgain || {})[id] = ((r.snapAgain || {})[id] || 0) + 1); persist(); return n; }
  /* 他自己清空的：App 存下的范围是空的，或者取消记录比作答新 */
  function cleared(r, id) {
    const a = (r.ans || {})[id], g = (r.gone || {})[id];
    return inkOf(r, id) === false || (!!g && (!a || !a.t || g > a.t));   // v7：这次作答这道题的页都是空的
  }
  const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  /* 交上去的那张：圈了、像素对得上就按比例裁；没圈整张；圈了但对不上（圈完以后范围变了又没法换算）整张带 lost */
  /* 不是 JPEG 的（App 万一交回 PNG）、要缩小的：网页这边重新画成白底 JPEG（审查 7） */
  async function jpeg(data, max) {
    const im = await loadImg(data), W = im.naturalWidth, H = im.naturalHeight, k = Math.min(1, (max || 1e9) / Math.max(W, H, 1));
    const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h);
    const out = c.toDataURL('image/jpeg', 0.82); c.width = c.height = 0;
    return { data: out, w, h };
  }
  /* v14 / v15：圈的位置（纸面坐标 pp）原样重新导出一张（v15 不再留边）；比一块还大再切块。cropBox = pp；
     crop 照原意 = 交的这张在整张草稿图上的位置（整张 = 这页 bounds 四周留 40，没有 bounds 用整张导出的 box；都没有不带 crop）。圈的地方擦光了 → null（交整张带 lost） */
  async function cutPP(pg, pp, xw) {   // xw：整张导出的那次结果（看它的 bounds / box）
    const R = pp.map(r2), W = R[2] - R[0], H = R[3] - R[1];
    const B = xw && Array.isArray(xw.bounds) && xw.bounds.length === 4 ? [xw.bounds[0] - 40, xw.bounds[1] - 40, xw.bounds[2] + 40, xw.bounds[3] + 40] : xw && Array.isArray(xw.box) && xw.box.length === 4 ? xw.box : null;
    let crop = null;
    if (B && B[2] > B[0] && B[3] > B[1]) {
      const x0 = cl01((R[0] - B[0]) / (B[2] - B[0])), y0 = cl01((R[1] - B[1]) / (B[3] - B[1])), x1 = cl01((R[2] - B[0]) / (B[2] - B[0])), y1 = cl01((R[3] - B[1]) / (B[3] - B[1]));
      if (x1 > x0 && y1 > y0) crop = [x0, y0, x1 - x0, y1 - y0].map(r4);
    }
    if (Math.min(W, H) > 1400 || Math.max(W, H) > 2000) {   // 横竖都装不进一块（2000×1400）：这一块再切
      const t = await Kit.draft.snapTiles(pg, { rect: R });
      if (t.ok && t.tiles.length) return Object.assign(tiledPic(t, pg, false), { crop, cropBox: pp });
      if (t.why === 'empty') return null;
      throw new Error('tiles');
    }
    const x = await Kit.draft.snap(pg, { rect: R, scale: TILE_PX, max: MAXPX });
    if (!x.ok) { if (x.why === 'empty') return null; throw new Error('snap'); }
    const j = /^data:image\/jpeg;base64,/.test(String(x.data)) ? x : Object.assign({}, x, await jpeg(x.data));
    return { data: j.data, w: j.w, h: j.h, crop, cropBox: pp, lost: false, pg };
  }
  async function prep(r, id, x) {
    if (!/^data:image\/jpeg;base64,/.test(String(x.data))) x = Object.assign({}, x, await jpeg(x.data));
    /* 终审 6：App 的回复不带 box / part，太长（只取了看得见的那块）按 draft.js 存下的范围看 */
    const pg = x.pg || baseKey(r, id);   // v7：导的是哪一页
    if (!x.part && NATIVE() && Kit.draft.snapFit && Kit.draft.snapFit(pg) === 'big') x = Object.assign({}, x, { part: true });
    const s = ((r.ans || {})[id] || {}).sel, whole0 = (lost) => ({ data: x.data, w: x.w, h: x.h, crop: null, lost, part: !!x.part, pg });
    /* v14：长纸（精确后端）整张交 = 总览 + 分块；分块失败退回一张 */
    const whole = async (lost) => { if (longX(x)) { const t = await Kit.draft.snapTiles(pg, { bounds: x.bounds }); if (t.ok && t.tiles.length) return tiledPic(t, pg, lost); } return whole0(lost); };
    if (!s) return whole(false);
    if (selPg(r, id, s) !== pg) return whole(true);   // v7：导的不是圈的那页（不该有）：整张
    if (exact() && (s.pp || (s.pr && longX(x)))) {   // v14：纸面坐标重导（记了 pp 的；短纸圈的、后来写长了的按 pr 换算）
      const pp = ppOf(s), y = pp ? await cutPP(pg, pp, x) : null;
      return y || whole(true);
    }
    if (x.part || !s.pr) return whole(true);   // 审查 1：导出的只是看得见的那块 / 圈的时候不知道纸面范围：交整张
    let t = s;
    if (Array.isArray(x.box) && x.box.length === 4) {   // 浏览器：导出带纸面范围，和圈的时候的对一遍，变了按纸面坐标换算
      if (!x.box.every((v, k) => Math.abs(v - s.pr[k]) < 0.5)) { t = remap(s, s.pr, x.box, [x.w, x.h]); if (!t) return whole(true); }
    } else if (Math.abs(x.w - s.iw) > 2 || Math.abs(x.h - s.ih) > 2) return whole(true);
    const im = await loadImg(x.data), W = im.naturalWidth, H = im.naturalHeight;
    const sx = Math.max(0, Math.floor(t.x * W)), sy = Math.max(0, Math.floor(t.y * H));
    const cw = Math.max(1, Math.min(W, Math.ceil((t.x + t.w) * W)) - sx), ch = Math.max(1, Math.min(H, Math.ceil((t.y + t.h) * H)) - sy);
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); g.drawImage(im, sx, sy, cw, ch, 0, 0, cw, ch);
    const data = c.toDataURL('image/jpeg', 0.85); c.width = c.height = 0;
    return { data, w: cw, h: ch, crop: [t.x, t.y, t.w, t.h].map(r4), lost: false, pg };
  }
  /* 交卷前逐题导出主观题（遮罩数 k/n）：M.snaps = {run, res: {题号: ok | empty | error}}，导出的图（裁好的）放 CACHE 等交上卷再传 */
  const CACHE = new Map();
  async function snapAll(r, ids, res0) {
    const box = $('#exSnap'), n = $('#exSnapN'), tl = $('#exSnapT'), res = res0 || {}, t0 = Date.now(); let k = 0, fails = 0, cancel = false, stop = null, lim = SNAP_ALL;
    M.snaps = { run: r.run, res, pg: M.snaps && M.snaps.run === r.run && M.snaps.pg ? M.snaps.pg : {} };   // v7 pg：每题导的是哪一页
    if (Kit.draft.flush) Kit.draft.flush();   // 审查 12：当前这份先发出去（draft.js v17 的 readDoc 会等它落地）
    const off = new Promise((y) => { stop = y; }); M.snapStop = () => stop({ cancel: true });
    box.classList.add('on'); if (tl) tl.hidden = true;
    try {
      for (const id of ids) {
        if (Date.now() - t0 > lim) break;   // 审查 8：总共最多等 40 秒（v14：分块的每块加 2 秒，最多 120 秒），剩下的交卷后在后台补
        n.textContent = (++k) + '/' + ids.length;
        const x = await Promise.race([snapPick(r, id), off]);   // v7：挑哪一页见 snapPick
        if (x.cancel) { cancel = true; break; }   // 点了取消：回做题屏
        if (x.ok) {
          res[id] = 'ok'; fails = 0; M.snaps.pg[id] = x.pg;
          if (tl) tl.hidden = !longX(x);   // v14：长纸要切块，多等一会儿：出一行字
          try {
            const p = await Promise.race([prep(r, id, x), off]);
            if (p && p.cancel) { cancel = true; break; }   // 切块时点了取消
            CACHE.set(r.run + '|' + id, p);
            if (p.tiles) lim = Math.min(SNAP_CAP, lim + SNAP_TILE * p.tiles.length);
          } catch (e) { res[id] = 'error'; }
          if (tl) tl.hidden = true;
          if (!(r.ans[id] && r.ans[id].ink)) { r.ans[id] = Object.assign({}, r.ans[id], { ink: true, t: iso() }); touch(r); }
        } else if (x.why === 'empty') {
          res[id] = 'empty'; fails = 0; CACHE.delete(r.run + '|' + id);
          if (r.ans[id]) { delete r.ans[id]; (r.gone = r.gone || {})[id] = iso(); touch(r); }   // 导出来是空的：题号条也改成空心
        } else { res[id] = 'error'; CACHE.delete(r.run + '|' + id); if (x.again) againN(r, id); if (++fails >= 2) break; }   // 连着两题导不出（App 没回应 / 断网）：剩下的交卷后在后台补
      }
    } finally { M.snapStop = null; box.classList.remove('on'); paintStrip(); }
    return { res, cancel };
  }
  $('#exSnapX').addEventListener('click', () => { if (M.snapStop) M.snapStop(); });
  /* 把还没传的图传到电脑（交卷后、开机、每 25 秒、成绩单开着时）。每题现导现传，传上一张记一张；没连上就停，等下一轮 */
  const UP = new Set();
  async function upload(run) {
    let r = E.runs[run];
    if (!r || UP.has(run) || r.subPending || !['submitted', 'grading'].includes(r.state) || !snapOK() || !needPic(r).length) return;
    UP.add(run); M.lastUp = Date.now(); let got = false, bad = 0; const t0 = Date.now();
    const send0 = (id, p) => api('exam/img', p === 'empty' ? { run, id, empty: true } : { run, id, data: p.data, w: p.w, h: p.h, crop: p.crop, lost: p.lost || undefined, pg: p.pg || undefined, cropBox: p.cropBox || undefined, part: p.part || undefined });   // v7.1 pg：这张图是哪一页（电脑存进 pics[id].pg）；v15 part：只交了看得见的那块
    const refused = (y) => !y.ok && ![0, 503, 409, 404].includes(y.status);   // 电脑收到了但不收（400 / 413 / 415 / 500……），不是没连上
    /* v15 分块请求的回应（审查 1）：带 tile 的是新 server.py——成功 ok、没连上 / 被占着（503、retry）off、这题不收了（409 / 404）stop、别的（413 / 500 / 400…）no；
       不带 tile：没连上（0、502 / 503 / 504、offline）off；400 / 404 / 409 / 415 的 JSON 对象才是老 server.py（old，它把分块当草稿页、存盘前就拒了）；别的不带 tile 的（413 / 500…）也算 no */
    const tileSt = (y) => {
      const o = y.data && typeof y.data === 'object' ? y.data : null;
      if (o && o.offline) return 'off';
      if (o && 'tile' in o) return y.ok ? 'ok' : y.status === 503 || o.retry ? 'off' : y.status === 409 || y.status === 404 ? 'stop' : y.status === 500 ? 'e500' : 'no';   // v16：带 tile 的 500 是电脑一时出错（锁等满、换名失败），先不算不收
      if (!y.status || [502, 503, 504].includes(y.status)) return 'off';
      if (o && [400, 404, 409, 415].includes(y.status)) return 'old';
      return 'no';
    };
    /* v14 分块：先一块块传（tile + dv:null，网址带 ?tile=），再传总览带清单。回 'ok'（p.tMiss = 传不上的块号）/ 'old' / 'off' / 'stop'（这题不收了）/ 'recut'（要补传的块图已经放掉了）。
       only：电脑说缺的那几块（补传）；不给 only 时传过的块（k.up）不再传 */
    const putTiles = async (id, p, only) => {
      for (const k of p.tiles) {
        if (only ? !only.includes(k.i) : k.up || p.tMiss.includes(k.i)) continue;
        if (!k.data) return 'recut';
        const b = { run, id, tile: k.i, dv: null, data: k.data, w: k.w, h: k.h, box: k.box, pg: p.pg || undefined };
        let st = tileSt(await api('exam/img?tile=' + k.i, b));
        if (st === 'e500') { k.e5 = (k.e5 || 0) + 1; if (k.e5 < 2) return 'off'; st = 'no'; } else k.e5 = 0;   // v16 复审 2：同一块连着 2 轮 500 才算不收，头一回当没连上、下一轮重传
        if (st === 'no') {   // 这块太大 / 不认：缩小重压再试一次
          const q = await jpeg(k.data, 1600).catch(() => null);
          if (q) { st = tileSt(await api('exam/img?tile=' + k.i, Object.assign({}, b, q))); if (st === 'ok') Object.assign(k, q); if (st === 'e500') st = 'no'; }
        }
        if (st === 'ok') { k.up = true; k.data = null; p.tMiss = p.tMiss.filter((v) => v !== k.i); continue; }   // v15 审查 4：传上了就放掉这块的图（只留尺寸）
        if (st === 'no') { if (!p.tMiss.includes(k.i)) p.tMiss.push(k.i); continue; }   // 还是不收：这块记缺，总览照传
        return st;
      }
      return 'ok';
    };
    const send = async (id, p) => {
      if (p === 'empty' || p === 'gone' || !p.tiles || !p.tiles.length) return send0(id, p);
      p.tMiss = p.tMiss || [];
      const halt = (st) => { if (st === 'recut') CACHE.delete(run + '|' + id); return { ok: false, status: st === 'stop' ? 409 : 0, data: null }; };   // recut：下一轮重新导、重新切
      const st = await putTiles(id, p);
      if (st === 'old') return send0(id, p);   // 旧 server.py：只交总览（和以前交的一样大）
      if (st !== 'ok') return halt(st);
      const main = () => {
        const ok = p.tiles.filter((k) => !p.tMiss.includes(k.i));
        const o = { run, id, data: p.data, w: p.w, h: p.h, crop: p.crop, lost: p.lost || undefined, pg: p.pg || undefined, cropBox: p.cropBox || undefined, part: p.part || undefined,
          squeezed: p.squeezed || undefined, tilesMiss: p.tMiss.length ? p.tMiss.slice().sort((a, b) => a - b) : undefined };
        if (ok.length) o.tiles = ok.map((k) => ({ i: k.i, w: k.w, h: k.h }));   // v15 审查 2：一块都没传上不带清单，只交总览 + tilesMiss
        return api('exam/img', o);
      };
      let y = await main();
      if (y.status === 409 && y.data && Array.isArray(y.data.missTiles) && y.data.missTiles.length) {   // 电脑说少了哪几块（断过线 / 清单对不上）：补传一次再交
        const s2 = await putTiles(id, p, y.data.missTiles.map(Number));
        if (s2 !== 'ok') return halt(s2);
        y = await main();
        if (y.status === 409 && y.data && y.data.missTiles) return { ok: false, status: 0, data: null };   // 还对不上：等下一轮
      }
      return y;
    };
    try {
      for (const id of needPic(r)) {
        if (Date.now() - t0 > UP_ALL || bad >= 2) break;   // 审查 8：这一轮最多 60 秒、连着两题导不出就停，等下一轮
        r = E.runs[run]; if (!r || !needPic(r).includes(id) || ((r.upBad || {})[id] || 0) >= 2) continue;
        let p = CACHE.get(run + '|' + id);
        if (!p) {
          const x = await snapPick(r, id);   // v7：交卷时定了的那页；没定的挑最后写过的那页
          if (x.ok) p = await prep(r, id, x).catch(() => null);
          else if (x.why === 'empty') p = 'empty';
          else if (x.again && againN(r, id) >= 2) p = cleared(r, id) ? 'empty' : 'gone';   // 终审 2：累计两次还是空：清过的按没做，否则记"图没传上"
          if (!p) { bad++; continue; }
        }
        bad = 0;
        let y = p === 'gone' ? { ok: false, status: -1 } : await send(id, p);
        if (p === 'gone') { y = await api('exam/img', { run, id, fail: true, why: 'empty' }); if (y.ok) p = 'fail'; else if (refused(y)) { const r1 = E.runs[run]; if (r1) { (r1.upBad = r1.upBad || {})[id] = ((r1.upBad || {})[id] || 0) + 1; persist(); } continue; } }
        if (refused(y) && p !== 'empty' && p !== 'gone') {   // 审查 7：换一张小一点、网页这边重新压成 JPEG 的再试一次
          const q = await jpeg(p.data, 1600).catch(() => null);
          if (q) { const p2 = Object.assign({}, p, q); y = await send(id, p2); if (y.ok) p = p2; }
          if (refused(y)) {   // 还是不收：记一笔"图没传上"，这题他自己判，别的题照常判
            const why = String(y.status || '');
            y = await api('exam/img', { run, id, fail: true, why });
            if (y.ok) p = 'fail';
            else if (refused(y)) { const r1 = E.runs[run]; if (r1) { (r1.upBad = r1.upBad || {})[id] = ((r1.upBad || {})[id] || 0) + 1; persist(); } continue; }   // 电脑还是旧 server.py 不认 fail：记次数，两轮以后不再试
          }
        }
        r = E.runs[run]; if (!r) return;
        if (y.ok) {
          CACHE.delete(run + '|' + id); got = true;
          if (p && p.pg) (r.subPg = r.subPg || {})[id] = p.pg;   // v7：交上去的是哪一页（回看停在这页）
          r.pics = r.pics || {};
          r.pics[id] = p === 'empty' ? { st: 'empty', t: iso() } : p === 'fail' ? { st: 'fail', t: iso() } : { st: 'ok', f: y.data.name, w: p.w, h: p.h, crop: p.crop || undefined, lost: p.lost || undefined, t: iso(),
            tiles: p.tiles && y.data.tiles ? p.tiles.filter((k) => !(p.tMiss || []).includes(k.i)).map((k) => ({ i: k.i, w: k.w, h: k.h })) : undefined };   // v14：新 server.py 收了分块（回 tiles: 块数）才记
          if (p === 'empty') r.res[id] = { r: 'blank', by: 'auto', t: r.submitted };
          if (p === 'fail') r.res[id] = { r: 'unclear', by: 'auto', why: 'upload', t: r.submitted };
          if (y.data.state && (ORDER[y.data.state] || 0) > (ORDER[r.state] || 0)) r.state = y.data.state;
          persist(); if (M.card && M.card.run === run && S.exam) paintCard();
        } else if (y.status === 409 || y.status === 404) { CACHE.delete(run + '|' + id); got = true; }   // 电脑上这题不收图了（已经有了 / 判过了）：下面取电脑那份为准
        else break;   // 没连上：剩下的等下一轮
      }
    } finally { UP.delete(run); }
    if (got) { const z = await api('exam/run?run=' + encodeURIComponent(run)); if (z.ok) adopt(z.data, false); }
  }
  const upAll = () => Object.values(E.runs).forEach((r) => { if (r && !r.subPending && ['submitted', 'grading', 'graded'].includes(r.state)) upload(r.run).then(() => dvUpload(r.run)); });

  /* ---------- 草稿思路分析（v10）：交卷后把要分析的题的全部草稿页传上电脑（规矩见文件头 v10） ---------- */
  const DVPX = 1600, DV_ALL = 90000, DV_PAGES = 40, DV_DONE = 100;   // 草稿页图最长边；一轮最多多久；一题最多传几页、dvDone 最多列几个（同 exam_lib DV_PAGES_MAX / DV_DONE_MAX）
  /* 本机记的传草稿页进度（不写进 E.runs 那份作答，免得和对账、离线比较搅在一起）：{run: {sent: {页键: 1}, bad: {页键: 导不出几轮}, done: {题号: 1}}} */
  const LSD = LS + 'Dv', DVL = stored(LSD, {});
  Object.keys(DVL).forEach((k) => { if (!E.runs[k]) delete DVL[k]; });
  const dvl = (run) => DVL[run] || (DVL[run] = { sent: {}, bad: {}, done: {} });
  const dvSave = () => store(LSD, DVL);
  const DVB = new Set();   // 这次打开网页里试过、浏览器导不出（只有 App 格式的页）的题 run|题号：不再每 25 秒空转，留给平板（审查 9）
  const dvNeed = (r) => { const q = r && r.dv && r.dv.on && r.dv.q, l = r && DVL[r.run]; return q ? r.ids.filter((id) => q[id] && !q[id].done && !(l && l.done[id]) && !DVB.has(r.run + '|' + id)) : []; };
  const dvSkip = (r) => r.ids.filter((id) => r.types[id] === 'choice' && !pagesOf(r, id).some((p) => p.ink === true));   // 本机知道的页没有一页写过的选择题
  const DVU = new Set();
  async function dvUpload(run) {
    let r = E.runs[run];
    if (!r || DVU.has(run) || r.subPending || !['submitted', 'grading', 'graded'].includes(r.state) || !snapOK() || !dvNeed(r).length || needPic(r).length) return;   // 交卷图没传完的先等它（出分要它）
    DVU.add(run); M.lastDv = Date.now(); let bad = 0, got = false, off = false; const t0 = Date.now(), L = dvl(run), ts = Date.parse(r.submitted || '') || 0;
    const refused = (y) => !y.ok && ![0, 503, 504, 409, 404].includes(y.status);   // 电脑收到了但不收（400 / 413 / 415 / 500），不是没连上
    const bump = (k) => { L.bad[k] = (L.bad[k] || 0) + 1; dvSave(); return L.bad[k]; };
    const later = (k) => { const g = Kit.draft.PG && Kit.draft.PG[k]; return !!(g && ts && Math.max(g.w || 0, g.c || 0) > ts + 2000); };   // 交卷以后（回看时）又在这页写过 / 清过：那页已经不是考试时的样子
    try {
      const order = dvNeed(r).sort((a, b) => (r.types[a] === 'choice') - (r.types[b] === 'choice') || r.ids.indexOf(a) - r.ids.indexOf(b));   // 主观题先（判分等它），选择题后
      for (const id of order) {
        if (off || Date.now() - t0 > DV_ALL || bad >= 2) break;   // 没连上 / 这一轮太久 / 连着两页导不出：等下一轮
        r = E.runs[run]; if (!r || !dvNeed(r).includes(id)) continue;
        const base = baseKey(r, id), ps = Kit.draft.pagesAsync ? await Kit.draft.pagesAsync(base) : [{ k: base, n: 1, ink: null }];
        const subj = r.types[id] !== 'choice';
        const all = ps.filter((p) => (subj ? p.ink !== false : p.ink === true) && (p.k === base || p.k.indexOf(base + '_') === 0)).map((p) => p.k);   // 只要这次作答这道题的页；主观题不确定有没有字的也导，选择题只导确定写过的
        const keys = all.slice(0, DV_PAGES);   // 一题只传前 40 页有笔迹的，其余列进 dvDone 算缺页（审查 7）
        let left = false;
        for (const k of keys) {
          if (off || Date.now() - t0 > DV_ALL || bad >= 2) { left = true; break; }
          const have = ((((E.runs[run] || {}).dv || {}).q || {})[id] || {}).pages || {};
          if ((have[k] && have[k].st !== 'fail') || L.sent[k]) continue;   // 传过的不再传
          let body;
          if (later(k)) body = { run, id, dv: k, fail: true, why: 'later' };
          else {
            let x = await Promise.race([Kit.draft.snap(k, { max: DVPX }), wait(SNAP_ONE, { ok: false, why: 'error', slow: true })]);
            if (!x.ok && x.why !== 'empty' && !x.slow) x = await Promise.race([Kit.draft.snap(k, { max: DVPX }), wait(SNAP_ONE, { ok: false, why: 'error', slow: true })]);
            if (x.ok) {
              bad = 0;
              let p = { data: x.data, w: x.w, h: x.h };
              if (!/^data:image\/jpeg;base64,/.test(String(p.data))) p = await jpeg(p.data, DVPX).catch(() => null);
              body = p ? { run, id, dv: k, data: p.data, w: p.w, h: p.h } : null;
              if (!body) { left = true; if (bump(k) >= 2) body = { run, id, dv: k, fail: true, why: 'jpeg' }; else continue; }
            } else if (x.why === 'empty') {
              const pi = ps.find((p) => p.k === k);
              if (!NATIVE() && pi && pi.ink === true) { left = true; DVB.add(run + '|' + id); continue; }   // 浏览器画不出 App 写的页（电脑列表说有字）：留给平板传，这次打开网页里这题不再试
              body = { run, id, dv: k, empty: true };
            } else {
              bad++; left = true;
              if (bump(k) < 2) continue;   // 这一轮导不出：下一轮再来；累计两轮还不行记传不上
              body = { run, id, dv: k, fail: true, why: 'snap' };
            }
          }
          let y = await api('exam/img', body);
          if (refused(y) && body.data) {   // 太大 / 不认：缩小重压再试一次，还不行记传不上
            const q = await jpeg(body.data, 1000).catch(() => null);
            if (q) y = await api('exam/img', Object.assign({}, body, q));
            if (refused(y)) y = await api('exam/img', { run, id, dv: k, fail: true, why: String(y.status || '') });
          }
          if (y.ok) { got = true; L.sent[k] = 1; dvSave(); }
          else if (y.status === 409 || y.status === 404) { got = true; left = true; L.done[id] = 1; dvSave(); break; }   // 电脑上这题不收了（已经写了分析 / 不在范围）：不再传，下面取电脑那份为准
          else if (refused(y)) { L.sent[k] = 1; dvSave(); }   // 电脑收到了但永久不收（413 超页数 / 超体积、400……）：这页放弃（电脑按缺页记），接着传后面的（审查 7）
          else { off = true; left = true; }   // 没连上
        }
        if (left) continue;
        const y = await api('exam/img', { run, id, dvDone: all.slice(0, DV_DONE) });
        if (y.ok || y.status === 409 || y.status === 404 || refused(y)) { got = y.ok || got; L.done[id] = 1; dvSave(); }   // 永久不收的 dvDone 也不再发（电脑等满期限照样判，材料写"没传完"）
        else off = true;
      }
    } finally { DVU.delete(run); }
    if (got) { const z = await api('exam/run?run=' + encodeURIComponent(run)); if (z.ok) adopt(z.data, false); }
  }


  /* ---------- 圈选浮层（阶段 B）：这题草稿纸导出的图铺满，一根手指 / 笔拖一下或画个圈 = 圈一个方框（取外接矩形），两指放大挪动 ---------- */
  const mkEl = $('#exMark'), mkPg = $('#exMkPg'), mkIn = $('#exMkIn'), mkImg = $('#exMkImg'), mkBox = $('#exMkBox'), mkLine = $('#exMkPath polyline'), mkMsg = $('#exMkMsg');
  const MK = { tok: 0, r: null, id: null, x: null, box: null, save: null, pr: null, fw: 0, fh: 0, z: 1, tx: 0, ty: 0, ptr: new Map(), pts: null, pin: null, lock: false };
  async function markOpen() {
    const r = M.run, id = M.qid; if (!r || !id || r.types[id] === 'choice' || !snapOK()) return;
    if (Kit.draft.D.open) Kit.draft.close();
    leaveQ();
    const key = curPage(r, id), tok = ++MK.tok;   // v7：圈的是现在翻到的这一页
    Object.assign(MK, { r, id, pg: key, x: null, box: null, pr: null, pts: null, pin: null, lock: false, long: false }); MK.ptr.clear(); mkLong(false);
    mkIn.classList.remove('tl'); { const ts = mkIn.querySelector('.exmts'); if (ts) ts.innerHTML = ''; } if (mkTl) mkTl.hidden = true;   // v14
    mkImg.removeAttribute('src'); mkIn.classList.remove('on'); mkMsg.textContent = U('ui.exam.markLoading'); mkEl.classList.add('on'); mkPaint();
    const pr = Kit.draft.snapBox ? Kit.draft.snapBox(key) : null, fit = Kit.draft.snapFit ? Kit.draft.snapFit(key) : null;
    const x = await snapQ(r, id, undefined, key);
    if (tok !== MK.tok || !mkEl.classList.contains('on')) return;
    if (!x.ok) { mkMsg.textContent = U(x.why === 'empty' ? 'ui.exam.markEmpty' : 'ui.exam.markFail'); return; }
    if (longX(x)) {   // v14：长纸（精确后端）：切好的块从上到下排开，在其中一块里圈
      const t = await Kit.draft.snapTiles(key, { bounds: x.bounds });
      if (tok !== MK.tok || !mkEl.classList.contains('on')) return;
      if (t.ok && t.tiles.length) { mkTiles(t, (r.ans[id] || {}).sel, tok); return; }
      /* 切不出来：照旧（太长的出一行提示、整张交） */
    }
    /* 审查 1：写得太长（导出只取看得见的那块）：出一行提示，不让圈，只能整张交 */
    MK.long = !!x.part || (NATIVE() && fit === 'big'); mkLong(MK.long);
    /* 纸面范围：浏览器导出自己带（box）；App 的只在 snapBox 算出来的像素和这张图对得上时才记（App 报的范围万一是旧的，就不记，交卷时走整张） */
    MK.x = x; MK.pr = MK.long ? null : Array.isArray(x.box) ? x.box.slice() : pr && dims(pr, MAXPX).every((v, k) => Math.abs(v - [x.w, x.h][k]) <= 2) ? pr.map((v) => Math.round(v * 100) / 100) : null;
    const s = (r.ans[id] || {}).sel; MK.box = s && !MK.long && selPg(r, id, s) === key ? (s.pp && MK.pr ? ppIn(s.pp, MK.pr) : [s.x, s.y, s.w, s.h]) : null;   // v7：圈在别的页上的框不搬过来；v14：按纸面坐标记的换算到这张图上
    mkImg.onload = () => { if (tok !== MK.tok) return; mkMsg.textContent = ''; mkIn.classList.add('on'); mkFit(); mkPaint(); };
    mkImg.src = x.data;
  }
  /* v14：纸面矩形 pp 落在纸面范围 b 的图上的比例 [x, y, w, h]；落在外面 → null */
  function ppIn(pp, b) {
    const W = b[2] - b[0], H = b[3] - b[1], x0 = cl01((pp[0] - b[0]) / W), y0 = cl01((pp[1] - b[1]) / H), x1 = cl01((pp[2] - b[0]) / W), y1 = cl01((pp[3] - b[1]) / H);
    return x1 - x0 < 0.005 || y1 - y0 < 0.005 ? null : [x0, y0, x1 - x0, y1 - y0];
  }
  /* v14 长纸圈选：块从上到下排开（块之间空 TL_GAP），MK.x = {w, h, tl: [{i, y, w, h, box}]}，比例坐标对的是整列；框只能落在一块里 */
  const TL_GAP = 48, MK_TILE_PX = 1000, mkTl = $('#exMkTl');   // v15：浮层里每块图最长边
  function mkTiles(t, s, tok) {
    const W = Math.max(...t.tiles.map((k) => k.w)); let y = 0;
    const tl = t.tiles.map((k) => { const o = { i: k.i, y, w: k.w, h: k.h, box: k.box }; y += k.h + TL_GAP; return o; });
    const H = y - TL_GAP;
    MK.x = { w: W, h: H, tl, data: null }; MK.pr = null; MK.long = false; mkLong(false);
    MK.box = null;
    if (s && s.pp && selPg(MK.r, MK.id, s) === MK.pg) {   // 圈过：落在哪块（重叠最多的那块）就画在哪块
      let best = null, bo = 0;
      tl.forEach((k) => { const b = ppIn(s.pp, k.box); if (b && b[2] * b[3] > bo) { bo = b[2] * b[3]; best = [k, b]; } });
      if (best) { const [k, b] = best; MK.box = [b[0] * k.w / W, (k.y + b[1] * k.h) / H, b[2] * k.w / W, b[3] * k.h / H]; }
    }
    let box = mkIn.querySelector('.exmts'); if (!box) { box = document.createElement('div'); box.className = 'exmts'; mkIn.insertBefore(box, mkImg.nextSibling); }
    box.innerHTML = '';
    let left = tl.length;
    const done = () => { if (tok !== MK.tok || --left > 0) return; mkMsg.textContent = ''; mkIn.classList.add('on'); mkFit(); mkPaint(); };
    /* v15 审查 4：一块一块解码、缩到最长边 MK_TILE_PX 再挂（16 块原图一起挂要几百 MB），原图引用放掉；交卷的图按 pp 重导，不用这些 */
    const small = async (src) => {
      const im = await loadImg(src), k = Math.min(1, MK_TILE_PX / Math.max(im.naturalWidth, im.naturalHeight, 1));
      if (k >= 1) return src;
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', 0.85); c.width = c.height = 0; return d;
    };
    (async () => {
      for (let j = 0; j < tl.length; j++) {
        if (tok !== MK.tok) return;
        const k = tl[j], d = t.tiles[j].data; t.tiles[j].data = null;
        let src = d; try { src = await small(d); } catch (e) {}
        if (tok !== MK.tok) return;
        const im = document.createElement('img'); im.alt = ''; im.draggable = false; im.dataset.i = k.i;
        Object.assign(im.style, { left: '0', top: (k.y / H * 100) + '%', width: (k.w / W * 100) + '%', height: (k.h / H * 100) + '%' });
        im.onload = im.onerror = done; im.src = src; box.appendChild(im);
      }
    })();
    mkIn.classList.add('tl');
    if (mkTl) { mkTl.hidden = false; mkTl.textContent = String(U('ui.exam.markTiles')).replace('{n}', tl.length); }
  }
  /* 圈完的框（整列的比例）收进重叠最多的那一块里；收完太小返回 null */
  function tlClamp(b) {
    const X = MK.x, y0 = b[1] * X.h, y1 = (b[1] + b[3]) * X.h; let best = null, bo = 0;
    X.tl.forEach((k) => { const o = Math.min(y1, k.y + k.h) - Math.max(y0, k.y); if (o > bo) { bo = o; best = k; } });
    if (!best) return null;
    const ny0 = Math.max(y0, best.y), ny1 = Math.min(y1, best.y + best.h), nx0 = b[0], nx1 = Math.min(b[0] + b[2], best.w / X.w);
    if ((ny1 - ny0) / X.h * MK.fh * MK.z < 18 || (nx1 - nx0) * MK.fw * MK.z < 18) return null;
    return [nx0, ny0 / X.h, nx1 - nx0, (ny1 - ny0) / X.h];
  }
  /* 整列比例的框 → 那一块的比例 + 纸面坐标 */
  function tlSel(b) {
    const X = MK.x, cy = (b[1] + b[3] / 2) * X.h, k = X.tl.find((q) => cy >= q.y && cy <= q.y + q.h) || X.tl[0];
    const fx = b[0] * X.w / k.w, fy = (b[1] * X.h - k.y) / k.h, fw = b[2] * X.w / k.w, fh = b[3] * X.h / k.h, bw = k.box[2] - k.box[0], bh = k.box[3] - k.box[1];
    const pp = [k.box[0] + fx * bw, k.box[1] + fy * bh, k.box[0] + (fx + fw) * bw, k.box[1] + (fy + fh) * bh].map(r2);
    return { x: r4(fx), y: r4(fy), w: r4(fw), h: r4(fh), iw: k.w, ih: k.h, pr: k.box.slice(), pp };
  }
  function mkLong(on) { $('#exMkLong').hidden = !on; mkEl.classList.toggle('long', !!on); }
  function markClose() {
    MK.tok++; MK.x = null; MK.pts = null; MK.pin = null; MK.long = false; MK.ptr.clear(); mkLong(false); mkEl.classList.remove('on'); mkIn.classList.remove('on'); mkImg.removeAttribute('src');
    mkIn.classList.remove('tl'); const ts = mkIn.querySelector('.exmts'); if (ts) ts.innerHTML = ''; if (mkTl) mkTl.hidden = true;   // v14
  }
  function markDone() {
    const r = MK.r, id = MK.id;
    if (r && id && M.run === r && MK.x) {
      const a = r.ans[id], t = iso();
      if (MK.box && MK.x.tl) { r.ans[id] = { ink: true, t, sel: Object.assign(tlSel(MK.box), { pg: MK.pg && MK.pg !== baseKey(r, id) ? MK.pg : undefined, t }) }; }   // v14：长纸圈在一块里：记纸面坐标 pp
      else if (MK.box) { const [x, y, w, h] = MK.box.map(r4); r.ans[id] = { ink: true, t, sel: { x, y, w, h, iw: MK.x.w, ih: MK.x.h, pr: MK.pr || undefined, pg: MK.pg && MK.pg !== baseKey(r, id) ? MK.pg : undefined, t } }; }   // v7 pg：圈在第几页（第一页不写）
      else r.ans[id] = { ink: true, t, pg: MK.pg || undefined };   // 整张交（导得出图就是有字）；审查 9：圈选状态变了 t 换新；v7.1：记下看的是哪一页（第一页也写），交卷交这页
      touch(r); paintStrip(); paintMk();
    }
    markClose();
  }
  function mkFit() {
    const W = mkPg.clientWidth, H = mkPg.clientHeight, s = Math.min((W - 32) / MK.x.w, (H - 32) / MK.x.h, 2);
    MK.fw = MK.x.w * s; MK.fh = MK.x.h * s; MK.z = 1; MK.tx = (W - MK.fw) / 2; MK.ty = (H - MK.fh) / 2;
    MK.zMax = 6;   // v15 审查 3：分块时放大上限放到任意一块能放满屏
    if (MK.x.tl) MK.x.tl.forEach((k) => { const sw = k.w / MK.x.w * MK.fw, sh = k.h / MK.x.h * MK.fh; if (sw > 0 && sh > 0) MK.zMax = Math.max(MK.zMax, Math.min((W - 32) / sw, (H - 32) / sh)); });
    mkXf();
  }
  function mkXf() {   // 放大以后不许把图挪出画面：比画面小就居中，比画面大就边不离开画面
    const W = mkPg.clientWidth, H = mkPg.clientHeight, w = MK.fw * MK.z, h = MK.fh * MK.z;
    MK.tx = w <= W - 32 ? (W - w) / 2 : Math.min(16, Math.max(W - 16 - w, MK.tx));
    MK.ty = h <= H - 32 ? (H - h) / 2 : Math.min(16, Math.max(H - 16 - h, MK.ty));
    mkIn.style.width = MK.fw + 'px'; mkIn.style.height = MK.fh + 'px';
    mkIn.style.transform = `translate(${MK.tx}px, ${MK.ty}px) scale(${MK.z})`;
    mkIn.style.setProperty('--mz', MK.z);
  }
  function mkZoom(z, cx, cy) {   // 以屏幕上 (cx, cy) 为中心缩放
    const b = mkPg.getBoundingClientRect(), px = cx - b.left, py = cy - b.top, nz = Math.max(1, Math.min(MK.zMax || 6, z));
    const ux = (px - MK.tx) / MK.z, uy = (py - MK.ty) / MK.z;
    MK.z = nz; MK.tx = px - ux * nz; MK.ty = py - uy * nz; mkXf();
  }
  function mkPaint() {
    const b = MK.pts ? bboxOf(MK.pts) : MK.box;
    mkBox.classList.toggle('on', !!b);
    if (b) Object.assign(mkBox.style, { left: b[0] * 100 + '%', top: b[1] * 100 + '%', width: b[2] * 100 + '%', height: b[3] * 100 + '%' });
    mkLine.setAttribute('points', MK.pts && MK.pts.length > 1 ? MK.pts.map((p) => p[0].toFixed(4) + ',' + p[1].toFixed(4)).join(' ') : '');
    $('#exMkClr').disabled = !MK.box || !MK.x; $('#exMkOk').disabled = !MK.x;   // 图还没出来 / 空的 / 导不出：只能 ×
    mkEl.classList.toggle('has', !!MK.box);
  }
  const cl01 = (v) => Math.max(0, Math.min(1, v));
  function bboxOf(pts) {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    pts.forEach(([x, y]) => { x = cl01(x); y = cl01(y); if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; });
    return [x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)];
  }
  const mkPt = (e) => { const b = mkIn.getBoundingClientRect(); return [(e.clientX - b.left) / (b.width || 1), (e.clientY - b.top) / (b.height || 1)]; };
  mkPg.addEventListener('pointerdown', (e) => {
    if (!MK.x || !mkIn.classList.contains('on')) return;
    e.preventDefault(); try { mkPg.setPointerCapture(e.pointerId); } catch (x) {}
    MK.ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (MK.ptr.size === 1 && !MK.lock && !MK.long) { MK.pts = [mkPt(e)]; MK.save = MK.box; }   // 一根手指 / 笔：开始圈（太长的不让圈）
    else if (MK.ptr.size === 2) {   // 第二根手指落下：这一下不算圈，改成放大挪动
      MK.pts = null; MK.box = MK.save; MK.lock = true;
      const [a, b] = [...MK.ptr.values()];
      MK.pin = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: MK.z, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      mkPaint();
    }
  });
  mkPg.addEventListener('pointermove', (e) => {
    if (!MK.ptr.has(e.pointerId)) return;
    MK.ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (MK.pin && MK.ptr.size >= 2) {
      const [a, b] = [...MK.ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      MK.tx += m[0] - MK.pin.m[0]; MK.ty += m[1] - MK.pin.m[1]; MK.pin.m = m;   // 两指一起挪 = 挪图
      mkZoom(MK.pin.z * d / MK.pin.d, m[0], m[1]);
      return;
    }
    if (!MK.pts) return;
    const p = mkPt(e), q = MK.pts[MK.pts.length - 1];
    if (Math.hypot((p[0] - q[0]) * MK.fw * MK.z, (p[1] - q[1]) * MK.fh * MK.z) < 2) return;
    MK.pts.push(p); mkPaint();
  });
  function mkUp(e) {
    if (!MK.ptr.delete(e.pointerId)) return;
    if (MK.pts && !MK.ptr.size) {
      const b = bboxOf(MK.pts); MK.pts = null;
      if (e.type !== 'pointercancel' && b[2] * MK.fw * MK.z >= 18 && b[3] * MK.fh * MK.z >= 18) { const c = MK.x && MK.x.tl ? tlClamp(b) : b; if (c) MK.box = c; }   // 太小（点了一下）不算；v14 长纸：收进一块里
      mkPaint();
    }
    if (MK.ptr.size < 2) MK.pin = null;
    if (!MK.ptr.size) MK.lock = false;   // 两指放开以后剩下的那根不接着圈，全放开才行
  }
  mkPg.addEventListener('pointerup', mkUp);
  mkPg.addEventListener('pointercancel', mkUp);
  mkPg.addEventListener('wheel', (e) => {   // 电脑上：滚轮挪图，按住 Ctrl（触控板双指捏合）缩放
    if (!MK.x) return; e.preventDefault();
    if (e.ctrlKey) mkZoom(MK.z * Math.exp(-e.deltaY / 300), e.clientX, e.clientY);
    else { MK.tx -= e.deltaX; MK.ty -= e.deltaY; mkXf(); }
  }, { passive: false });
  mkBtn.addEventListener('click', markOpen);
  $('#exMkX').addEventListener('click', markClose);
  $('#exMkClr').addEventListener('click', () => { MK.box = null; mkPaint(); });
  $('#exMkOk').addEventListener('click', markDone);
  addEventListener('resize', () => { if (MK.x && mkIn.classList.contains('on')) { mkFit(); mkPaint(); } });

  /* ---------- 交卷 ---------- */
  async function askSubmit() {
    const r = M.run; if (!r || M.asking) return;
    if (Kit.draft && Kit.draft.D.open) Kit.draft.close();   // 草稿纸开着先收起（收起时存盘）
    markClose(); leaveQ();
    M.asking = true;
    let sn = {}, cancel = false;
    try { const subj = subjOf(r); if (subj.length && snapOK()) ({ res: sn, cancel } = await snapAll(r, subj)); }   // 先把主观题逐题导出：空的当场知道，确认框里的数靠它
    finally { M.asking = false; }
    if (M.run !== r) return;
    if (cancel) { r.ids.forEach((id) => CACHE.delete(r.run + '|' + id)); M.snaps = null; return; }   // 审查 8：整理时点了取消：回做题屏
    /* 没作答：选择题没选的 + 主观题导出是空的；导不出的那几题按 ink 估 */
    const n = r.ids.filter((id) => (r.types[id] === 'choice' ? !isAns(r, id) : sn[id] === 'ok' ? false : sn[id] === 'empty' ? true : !isAns(r, id))).length;
    $('#exSureT').textContent = n ? String(U('ui.exam.sure')).replace('{n}', n) : U('ui.exam.sureAll');
    $('#exSure').dataset.n = n;
    M.sure = sureSig(r);
    $('#exSure').classList.add('on');
  }
  /* 审查 2：确认框打开时当前这题草稿纸的样子（纸面范围、笔画数、存盘时刻、开没开）；点交卷时变了就重新导出这一题 */
  const sureSig = (r) => {
    const id = M.qid, d = Kit.draft; if (!r || !id || r.types[id] === 'choice' || !d) return '';
    const key = curPage(r, id), doc = d.D.id === key && d.D.doc ? d.D.doc : null;   // v7：现在翻到的这一页；页数、各页有没有字也算
    return JSON.stringify([key, pagesOf(r, id).map((x) => [x.k, x.ink, x.w]), doc ? [doc.t || 0, doc.s.length] : null, d.snapBox ? d.snapBox(key) : null, d.hasInk ? d.hasInk(key) : null, !!d.D.open]);
  };
  function hideSure() { $('#exSure').classList.remove('on'); }
  $('#exSub').onclick = askSubmit;
  $('#exSureBack').onclick = () => { hideSure(); sheet(false); if (M.snaps && M.run && M.snaps.run === M.run.run) { M.run.ids.forEach((id) => CACHE.delete(M.run.run + '|' + id)); M.snaps = null; } };   // 回去接着做：还会再写，导出的作废
  $('#exSure').addEventListener('click', (e) => { if (e.target === e.currentTarget) $('#exSureBack').onclick(); });
  $('#exSureGo').onclick = async () => {
    const r = M.run; if (!r || M.going) return;
    const id = M.qid, open = !!(Kit.draft && Kit.draft.D.open), moved = open || sureSig(r) !== M.sure;
    if (open) Kit.draft.close();
    if (moved && id && r.types[id] !== 'choice' && snapOK() && M.snaps && M.snaps.run === r.run) {   // 审查 2：确认框开着时这题的草稿纸动过：这一题重新导出再交
      M.going = true; let c = false;
      try { leaveQ(); ({ cancel: c } = await snapAll(r, [id], M.snaps.res)); } finally { M.going = false; }
      if (c || M.run !== r) { hideSure(); if (M.run === r) { r.ids.forEach((k) => CACHE.delete(r.run + '|' + k)); M.snaps = null; } return; }
    }
    hideSure(); submit();
  };
  async function submit() {
    const r = M.run; if (!r || r.state !== 'doing') return;
    clearTimeout(M.saveT); markClose();
    const sn = M.snaps && M.snaps.run === r.run ? M.snaps.res : {}, spg = M.snaps && M.snaps.run === r.run ? M.snaps.pg || {} : {};
    r.subPg = {}; Object.keys(spg).forEach((id) => { if (sn[id] === 'ok' && spg[id]) r.subPg[id] = spg[id]; });   // v7：交卷时导的是哪一页（补传、回看用）
    r.submitted = iso(); r.saved = r.submitted;
    const qs = await Promise.all(r.ids.map((id) => (r.types[id] === 'choice' ? qget(id) : null)));   // 交卷以后才读答案：本机先判一遍（断网也出成绩单），电脑判的为准
    const res = {}; r.empty = {};
    r.ids.forEach((id, k) => {
      if (r.types[id] !== 'choice') {   // 主观题：导出是空的记没做（交卷时告诉电脑），其余等判卷
        if (sn[id] === 'empty') { res[id] = { r: 'blank', by: 'auto', t: r.submitted }; r.empty[id] = 1; } else res[id] = { r: 'wait' };
        return;
      }
      const ch = (r.ans[id] || {}).choice, key = qs[k] && /^[A-D]$/.test(String(qs[k].answer || '')) ? qs[k].answer : null;
      const alt = key && qs[k].alt && /^[A-D]$/.test(qs[k].alt) ? qs[k].alt : null;   // 题目包里答案有争议的：两个都算对（同 exam_lib.submit）
      res[id] = !ch ? { r: 'blank', by: 'auto', t: r.submitted } : key ? Object.assign({ r: ch === key || ch === alt ? 'ok' : 'no', by: 'auto', t: r.submitted }, alt ? { alt } : {}) : { r: 'wait' };
    });
    r.res = res; r.state = Object.values(res).some((x) => x.r === 'wait') ? 'submitted' : 'graded'; if (r.state === 'graded') r.graded = r.submitted;
    r.subPending = true; r.dirty = true; E.cur = null; M.snaps = null; persist();
    S.draftKey = null; M.qid = null;
    openCard(r);
    push(r);
  }

  /* ---------- 成绩单 ---------- */
  const listEl = $('#exCard'), cardL = $('#exCardL');
  function openCard(r) {
    if (Kit.draft && Kit.draft.D.open && M.run) Kit.draft.close();
    cover(); hideSure(); markClose(); sheet(false);
    M.card = r; M.run = null; M.qid = null; S.draftKey = null; M.at = {};   // v11：看到第几步只记"这次看成绩单期间"
    $('#app').classList.add('card');
    paintHead(); paintCard(); listEl.scrollTop = 0; poll();
    if (!r.subPending) api('exam/run?run=' + encodeURIComponent(r.run)).then((x) => { if (x.ok) adopt(x.data, false); upload(r.run).then(() => dvUpload(r.run)); });
  }
  /* 还能重做的：等判卷的不算；结果已经并进作答记录的按最新记录现算，还没并进去（没连上电脑）的按这次的结果（看不清没自判的算） */
  function redoIds(r) {
    const ap = apOf(r.run);
    return r.ids.filter((id) => { const x = (r.res || {})[id]; if (!x || !DONE.includes(x.r)) return false; return ap[id] ? wrong(id) : x.r !== 'ok'; });
  }
  /* 一行的状态：主观题还在等判、电脑上又没有它的图 = 图还没传上 */
  const rowSt = (r, id) => { const x = (r.res || {})[id] || { r: 'wait' }; if (x.r === 'wait' && r.types[id] !== 'choice' && !(r.pics || {})[id]) return 'up'; return DONE.includes(x.r) ? x.r : 'wait'; };
  const picUrl = (r, id, i) => 'exam/img?run=' + encodeURIComponent(r.run) + '&id=' + encodeURIComponent(id) + (i ? '&tile=' + i : '') + (DEMO ? '&demo=1' : '') + '&v=' + encodeURIComponent(((r.pics || {})[id] || {}).t || '');
  /* v14：大图 = 总览 + 一块块（从上到下排开往下翻）。分块用 tile=（App 的离线缓存键会去掉 t=） */
  const picUrls = (r, id) => [picUrl(r, id)].concat((((r.pics || {})[id] || {}).tiles || []).filter((k) => k && Number.isInteger(k.i)).map((k) => picUrl(r, id, k.i)));
  async function paintCard() {
    const r = M.card; if (!r) return;
    const tok = ++M.tok, qs = await Promise.all(r.ids.map(qget));   // 主观题的也取：补练的 tag 要看 unit / topic
    if (Kit.mock) await Kit.mock.ready();
    if (tok !== M.tok || M.card !== r) return;
    const tags = qs.map(tagOf);
    const cnt = { ok: 0, no: 0, blank: 0, unclear: 0, wait: 0 };
    r.ids.forEach((id) => { const k = ((r.res || {})[id] || {}).r; if (k in cnt) cnt[k]++; });
    const d = r.submitted ? new Date(r.submitted) : null, when = d && !isNaN(d) ? pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : '';
    const redo = redoIds(r), canRedo = redo.length && !doingOf(r.paper);
    const noPic = !r.subPending && !snapOK() && needPic(r).length, noGr = !r.subPending && r.state === 'grading' && hasWait(r) && M.watcher && M.watcher.online === false;
    const T = totalOf(r), estMark = estMk();
    const hL = `<p class="exat">${esc(U('ui.exam.at'))} <b>${esc(when)}</b></p>`
      + `<div class="exsum" data-pend="${T.pend}"><small>${esc(U('ui.exam.total'))}</small><b>${fmtP(T.s)}</b><span>/${fmtP(T.f)}</span><small>${esc(U('ui.exam.ptUnit'))}</small>${T.est ? estMark : ''}</div>`
      + (T.pend ? `<p class="exnote" data-k="scorePend">${esc(U('ui.exam.scorePend').replace('{n}', T.pend))}</p>` : '')
      + `<div class="excnt">${['ok', 'no', 'blank', 'unclear', 'wait'].filter((k) => k !== 'unclear' || cnt.unclear).filter((k) => k !== 'wait' || cnt.wait).map((k) => `<span data-r="${k}"><b>${cnt[k]}</b><small>${esc(U('ui.exam.st.' + k))}</small></span>`).join('')}</div>`
      + (canRedo ? `<button class="exbtn go" data-a="again">${`<b>${esc(U('ui.exam.redo'))}</b><span>· ${redo.length}</span>`}</button>` : '')
      + (r.subPending ? `<p class="exnote">${esc(U('ui.exam.offline'))}</p>` : '')
      + (noPic ? `<p class="exnote" data-k="noPic">${esc(U('ui.exam.noPic'))}</p>` : '')
      + (noGr ? `<p class="exnote" data-k="noGrader">${esc(U('ui.exam.noGrader'))}</p>` : '');
    const hR = `<div class="exrows">${r.ids.map((id, k) => {
      const b = bits(r, id, qs[k], tags[k], false);
      return `<div class="exrow${b.pl ? ' haspt' : ''}${b.an ? ' hasana' : ''}" role="button" tabindex="0" data-id="${esc(id)}" data-r="${b.st}"><b class="exno">${esc(lab(r, id))}</b>${b.chip}${b.by}<span class="exdet">${b.det}</span>${b.side}${b.pl}${b.ab}</div>`;
    }).join('')}</div>`;
    /* v15：和上次画的一字不差就不动 DOM——后台补传 / 轮询每回来一次都重画，正好赶上他点一行时整排换掉，这一下点击就丢了（accept_p 偶发进不了回看的根因） */
    if (cardL._h !== hL) { cardL.innerHTML = hL; cardL._h = hL; }
    if (listEl._h !== hR) { listEl.innerHTML = hR; listEl._h = hR; }
  }
  const estMk = () => `<small class="exest" title="${esc(U('ui.exam.estTip'))}">${esc(U('ui.exam.est'))}</small>`;
  const rich = (s) => (Kit.xin && Kit.xin.rich ? Kit.xin.rich(String(s), true) : esc(s));
  /* 成绩单一行的零件（v11 从 paintCard 拆出来，回看里"这题我做得怎样"那一块也用它）：q 这题（选择题的答案）、tag 补练的 tag；
     box = true（回看那一块）：不出"自己判"和"练同类题"的钮，思路分析默认展开；side 只有思路分析钮 + 缩略图（anab、thumb 也单给） */
  function bits(r, id, q, tag, box) {
    const x = (r.res || {})[id] || { r: 'wait' }, st = rowSt(r, id), pic = (r.pics || {})[id], sc = scoreOf(r, id);
    let det = '', side = '', by = '', pl = '', thumb = '';
    let chip = `<span class="exst" data-r="${st}">${esc(U('ui.exam.st.' + st))}</span>`;
    if (r.types[id] === 'choice') {
      const ch = ((r.ans || {})[id] || {}).choice, key = q && q.answer, alt = key ? x.alt || q.alt || null : null;   // alt：答案有争议，两个都算对
      det = (ch ? `${esc(U('ui.exam.mine'))} <b>${esc(ch)}</b> · ` : '') + (key ? `${esc(U('ui.exam.key'))} <b>${esc(key)}${alt ? ' / ' + esc(alt) : ''}</b>` : '')
        + (alt ? `<small class="exdis">${esc(U('ui.exam.disputed'))}</small>` : '');
    } else {
      if (x.note) det = `<span class="exnt">${rich(x.note)}</span>`;
      if (sc.parts) {   // v9：按小问给分的：小牌换成 得分/满分，下面一问一行
        chip = `<span class="exst exsc" data-r="${st}" data-p="${sc.s == null ? 'u' : sc.s >= sc.f ? 'full' : sc.s > 0 ? 'part' : 'zero'}" aria-label="${esc(U('ui.exam.st.' + st))} ${fmtP(sc.s)}/${fmtP(sc.f)}"><b>${fmtP(sc.s)}</b>/${fmtP(sc.f)}</span>` + (sc.est ? estMk() : '');
        pl = `<ol class="exparts">${x.parts.map((p) => `<li${p.u ? ' data-u="1"' : ''}><b class="expl">${esc(p.label || p.k)}</b><span class="exps">${fmtP(p.u && x.by !== 'self' ? null : p.s)}/${fmtP(p.max)}</span><span class="expw">${rich(p.why || '')}</span></li>`).join('')}</ol>`;
      }
      if (x.why === 'upload' || (x.r === 'wait' && ((r.upBad || {})[id] || 0) >= 2)) det = `<small class="exupf">${esc(U('ui.exam.upFail'))}</small>` + det;   // 审查 7：图传不上，自己判
      if (!box && (x.r === 'unclear' || x.by === 'self')) {   // 看不清：他自己判；判过的还能改（点中的那个描实）
        const on = (k) => (x.by === 'self' && (x.self || x.r) === k ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"');   // v9：有小问的看他点的（x.self），r 可能因别的问扣分是 no
        det += `<span class="exself">${x.r === 'unclear' ? `<small>${esc(U(sc.parts ? 'ui.exam.selfPart' : 'ui.exam.selfQ'))}</small>` : ''}<button data-self="ok"${on('ok')}>${esc(U('ui.exam.selfOk'))}</button><button data-self="no"${on('no')}>${esc(U('ui.exam.selfNo'))}</button></span>`;
      }
      if (x.by === 'self') by = `<small class="exby">${esc(U('ui.exam.bySelf'))}</small>`;
      if (pic && pic.st === 'ok') side = thumb = `<button class="exthumb" data-pic="${esc(id)}" aria-label="${esc(U('ui.exam.picView'))}"><img src="${esc(picUrl(r, id))}" alt="" loading="lazy" draggable="false"></button>`;
    }
    if (!box && (x.r === 'no' || x.r === 'blank') && tag) side = `<button class="exsame" data-same="${esc(id)}">${esc(U('ui.mock.go'))}</button>` + side;   // 做错 / 没做（看不清自己判错的也是 no）：练同类真题
    const an = x.ana && typeof x.ana.txt === 'string' && x.ana.txt ? x.ana : null, ao = !!an && (box || M.anaOpen.has(r.run + '|' + id));   // v10 思路分析：小按钮 + 展开的一整行；v11 回看那一块默认展开
    const anab = an ? `<button class="exanab" data-ana="${esc(id)}" aria-expanded="${ao}">${esc(U('ui.exam.ana'))}</button>` : '';
    side = anab + side;
    const ab = an ? `<div class="exana"${ao ? '' : ' hidden'}><p>${rich(an.txt)}</p>${an.miss > 0 ? `<small class="exanam">${esc(String(U('ui.exam.anaMiss')).replace('{n}', an.miss))}</small>` : an.part ? `<small class="exanam">${esc(U('ui.exam.anaPart'))}</small>` : ''}</div>` : '';
    return { st, chip, by, det, side, pl, ab, an, anab, thumb };
  }
  /* 看不清的题他自己判：本机马上改、并进作答记录，再发电脑（没连上记 selfQ，下一轮补发） */
  function selfJudge(r, id, v) {
    const x = (r.res || {})[id]; if (!x || !(x.r === 'unclear' || x.by === 'self') || r.subPending) return;
    const y = { r: v, by: 'self', was: 'unclear', note: x.note || '', t: iso() };
    if (x.why) y.why = x.why;
    if (x.ana) y.ana = x.ana;   // v10：思路分析留着（同 exam_lib.self_judge）
    if (Array.isArray(x.parts) && x.parts.length) {   // v9：只有看不清的那几问由他定（算对满分、算错 0），再按总分定对错（同 exam_lib.self_judge）
      const ps = x.parts.map((p) => Object.assign({}, p, { s: p.u ? (v === 'ok' ? p.max : 0) : p.s }));
      const sc = half(ps.reduce((a, p) => a + (+p.s || 0), 0));
      Object.assign(y, { parts: ps, score: sc, full: x.full, est: !!x.est, self: v, r: sc === x.full ? 'ok' : 'no' });
    }
    r.res[id] = y;
    (r.selfQ = r.selfQ || {})[id] = v; r.dirty = true;
    persist(); applyRes(r); paintCard(); push(r);
  }
  cardL.addEventListener('click', (e) => {
    const b = e.target.closest('.exbtn'); if (!b || b.dataset.a !== 'again' || !M.card) return;
    const r = M.card, ids = redoIds(r); if (!ids.length) return;
    const types = {}; ids.forEach((id) => { types[id] = r.types[id]; });
    stopPoll(); start(r.paper, 'redo', { ids, types });
  });
  function rowClick(e) {
    if (!M.card) return;
    const th = e.target.closest('.exthumb'); if (th) { A.sheet(picUrls(M.card, th.dataset.pic)); return; }   // 缩略图：大图看他交上去的那张
    const sb = e.target.closest('[data-self]'); if (sb) { selfJudge(M.card, sb.closest('.exrow').dataset.id, sb.dataset.self); return; }
    const sm = e.target.closest('[data-same]'); if (sm) { sameGo(sm.dataset.same); return; }   // 练同类真题
    const ab = e.target.closest('[data-ana]'); if (ab) { anaToggle(ab); return; }   // v10：展开 / 收起思路分析
    if (e.target.closest('.exana')) return;   // 读分析时点到字上：不进讲解
    const b = e.target.closest('.exrow'); if (!b) return;
    const dk = M.card.draft ? pgFor(M.card, b.dataset.id) : null;   // v6：回看用这次作答这一题的草稿纸；v7：停在交上去的那页
    if (BK[b.dataset.id]) { M.row = b.dataset.id; solView(b.dataset.id, true, dk, true); return; }   // 题目包的题没有讲解页：原题 + 官方解析图，× 回成绩单（v11：带换题钮）
    openRv(b.dataset.id);
  }
  /* v11：进一道讲解题的回看（成绩单点一行、回看里换题都走这里）：成绩单这层收起，讲解页打开这道题（不出开讲前那一屏）。
     这次看成绩单期间看过的题，从上次看到的那一步接着（M.at → open 的 at）。then：新那页开好了（或开不了）再做的事（从看图层过来时收看图层） */
  function openRv(id, then) {
    const r = M.card, dk = r.draft ? pgFor(r, id) : null, x = (r.res || {})[id];
    M.row = id; stopPoll();
    S.exam = false; $('#app').classList.remove('exam', 'card');   // 成绩单这层收起，讲解页打开这道题（不出开讲前那一屏）
    A.closeAll();
    const rv = Object.assign({ demo: DEMO, run: r.run }, dk ? { dk, q: id } : {});
    if (DEMO && x && DONE.includes(x.r)) rv.rec = recOf(r, id, x, null);   // 演示不写作答记录：讲解页标他选的那项用这一条
    const at = M.at[r.run + '|' + id], tok = ++M.goTok;
    M.goBusy = true; paintNav(id, 'rv');
    return A.open(id, at != null ? { review: rv, at } : { review: rv }).then(() => {
      if (tok !== M.goTok) return; M.goBusy = false; M.goAt = performance.now(); if (then) then(); paintRv();
    }, () => { if (tok !== M.goTok) return; M.goBusy = false; if (then) then(); back(); });
  }

  /* ---------- v11 回看换题：队列、上一题 / 下一题、"这题我做得怎样" ---------- */
  /* 没做对：成绩单那一行的状态不是"正确"（错、没做、看不清、等判卷、图没传上；自己判过的按自判），或者有小问分没拿满 */
  const notOk = (r, id) => { if (rowSt(r, id) !== 'ok') return true; const sc = scoreOf(r, id); return !!sc.parts && sc.s != null && sc.f != null && sc.s < sc.f; };
  /* id 往后（d = 1）/ 往前（d = -1）第一道没做对的题；id 自己做没做对都行；没有 → null */
  function nbr(r, id, d) { const i = r.ids.indexOf(id); if (i < 0) return null; for (let k = i + d; k >= 0 && k < r.ids.length; k += d) if (notOk(r, r.ids[k])) return r.ids[k]; return null; }
  const rvOn = () => !!(M.card && !S.exam && S.review && S.review.run === M.card.run && S.id);   // 正在看从这份成绩单点进的讲解
  const solRv = () => sv.classList.contains('on') && sv.classList.contains('rv') && !!M.sol;   // 看图层是从成绩单进的
  const curQ = () => (solRv() ? M.sol : rvOn() ? S.id : M.row);
  /* 离开一道讲解题的回看时记下看到第几步 */
  function keepAt() { if (rvOn() && S.P && !solRv()) M.at[M.card.run + '|' + S.id] = S.P.index; }
  /* 换题后 350ms 内再点上一题 / 下一题（两处的钮、讲到最后再往下走）不算：连点两下只走一道。从换题开始和新那页开好各算一次 */
  const calm = () => performance.now() - M.goAt < 350;
  /* 从回看直接去成绩单上的另一题，效果同"回成绩单再点那一行"，中间不闪成绩单 */
  function go(id) {
    const r = M.card; if (!r || !r.ids.includes(id) || M.goBusy || calm()) return false;
    M.goAt = performance.now(); keepAt();
    const dk = r.draft ? pgFor(r, id) : null;
    if (BK[id]) {   // 题目包的题：看图层。从讲解过去先把成绩单垫在底下（同 ‹），看图层一盖上去，这一帧里看不到成绩单
      if (!S.exam) back();
      M.row = id; solView(id, true, dk, true); return true;
    }
    if (solRv()) { openRv(id, () => solClose()); return true; }   // 从看图层过去：新那页开好了再收看图层
    openRv(id); return true;
  }
  /* 下一题：没有了就回成绩单；上一题：没有就什么都不做（钮本来就不出） */
  function nextQ() {
    const r = M.card; if (!r || M.goBusy || calm()) return;
    const n = nbr(r, curQ(), 1); if (n) { go(n); return; }
    if (solRv()) solClose(); else back();
  }
  function prevQ() { const r = M.card; if (!r || M.goBusy || calm()) return; const p = nbr(r, curQ(), -1); if (p) go(p); }
  /* 钮上的字：下一题 · 题号 / 返回成绩单；上一题 · 题号（没有就藏）。w = 'rv' 讲解页底栏那一对，'sv' 看图层那一对 */
  function paintNav(id, w) {
    const r = M.card; if (!r) return;
    const n = nbr(r, id, 1), p = nbr(r, id, -1), nx = $('#' + w + 'Next'), pv = $('#' + w + 'Prev');
    const put = (el, k, no) => { el.innerHTML = `<b>${esc(U(k))}</b>` + (no ? `<span>· ${esc(no)}</span>` : ''); };
    put(nx, n ? 'ui.exam.next' : 'ui.exam.backCard', n ? lab(r, n) : ''); nx.dataset.to = n || '';
    if (p) put(pv, 'ui.exam.prev', lab(r, p)); pv.hidden = !p; pv.dataset.to = p || '';
  }
  /* "这题我做得怎样"那一块：成绩单那一行的零件，竖着排。选择题：小牌 + 你选 · 答案一行；主观题：小牌（得分）、思路分析钮、缩略图一行，判卷说明、小问分各一块；思路分析默认展开 */
  function boxHTML(r, id, q) {
    const b = bits(r, id, q, null, true), ch = r.types[id] === 'choice';
    return `<div class="rvh">${b.chip}${b.by}${ch ? `<span class="exdet">${b.det}</span>` : '<i class="rvsp"></i>'}${b.anab}${b.thumb}</div>`
      + (!ch && b.det ? `<div class="exdet rvdet">${b.det}</div>` : '') + b.pl + b.ab;
  }
  const boxEl = $('#rvBox');
  /* 讲解页开好以后：钮的字、左栏那一块、进度条宽窄 */
  async function paintRv() {
    if (!rvOn()) { rvOff(); return; }
    const r = M.card, id = S.id; $('#app').classList.add('rvon'); paintNav(id, 'rv'); fitRv();
    const tok = ++M.boxTok, q = await qget(id); if (tok !== M.boxTok || !rvOn() || S.id !== id) return;
    boxEl.innerHTML = boxHTML(r, id, q); boxEl.scrollTop = 0;
    if (A.fitRail) A.fitRail();
  }
  /* 离开回看（回成绩单、关成绩单、讲解页换成别的）：钮和那一块收起（#app.rvon 去掉）、那一块清空、窄条的两个类去掉 */
  function rvOff() { $('#app').classList.remove('rvon', 'rvtight', 'rvwrap'); boxEl.innerHTML = ''; }
  new MutationObserver(() => { const a = $('#app'); if (a.classList.contains('rvon') && (!a.classList.contains('review') || a.classList.contains('exam'))) rvOff(); })
    .observe($('#app'), { attributes: true, attributeFilter: ['class'] });   // shell.js 打开别的讲解（S.review 清掉）时
  /* 进度条可拖的部分不到 300：两个钮去掉题号（.rvtight）；还不到 300：两个钮挪到下面一行（.rvwrap，题号留着）。只在回看里量 */
  function fitRv() {
    const app = $('#app'); if (!app.classList.contains('rvon') || S.exam) return;
    const tr = $('#track'); app.classList.remove('rvtight', 'rvwrap');
    if (tr.clientWidth < 300) { app.classList.add('rvtight'); if (tr.clientWidth < 300) app.classList.replace('rvtight', 'rvwrap'); }
  }
  new ResizeObserver(() => fitRv()).observe($('.bar'));
  function boxClick(e) {
    const r = M.card; if (!r) return;
    const th = e.target.closest('.exthumb'); if (th) { A.sheet(picUrls(r, th.dataset.pic)); return; }   // 缩略图：大图看他交上去的那张（同成绩单）
    const ab = e.target.closest('[data-ana]'), box = ab && ab.closest('.rvbox'), an = box && box.querySelector('.exana');
    if (an) { an.hidden = !an.hidden; ab.setAttribute('aria-expanded', String(!an.hidden)); }   // 思路分析：收起 / 展开
  }
  boxEl.addEventListener('click', boxClick);
  $('#rvNext').addEventListener('click', nextQ); $('#rvPrev').addEventListener('click', prevQ);
  $('#svNext').addEventListener('click', nextQ); $('#svPrev').addEventListener('click', prevQ);
  function anaToggle(b) {
    const row = b.closest('.exrow'), box = row && row.querySelector('.exana'); if (!box || !M.card) return;
    const k = M.card.run + '|' + row.dataset.id, on = box.hidden;
    box.hidden = !on; b.setAttribute('aria-expanded', String(on));
    if (on) M.anaOpen.add(k); else M.anaOpen.delete(k);
  }
  listEl.addEventListener('click', rowClick);
  listEl.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('exrow')) { e.preventDefault(); rowClick(e); } });
  /* 讲解页右上角 ‹ / 讲到最后再往下走（shell.js 调）：回成绩单，滚到刚才那一行 */
  function back() {
    if (!M.card) return;
    keepAt();   // v11：记下这题看到第几步
    ++M.goTok; M.goBusy = false; rvOff();   // v11：还在开的那一页（点了下一题马上 ‹）开好以后不再接着画回看
    cover(); $('#app').classList.add('card'); A.closeAll();
    paintHead(); paintCard().then(() => { const el = M.row && listEl.querySelector(`.exrow[data-id="${CSS.escape(M.row)}"]`); if (el) el.scrollIntoView({ block: 'center' }); });
    poll();
  }
  function closeCard() { stopPoll(); ++M.goTok; M.goBusy = false; rvOff(); M.card = null; M.row = null; M.at = {}; uncover(); }

  /* ---------- 做错练同类真题（阶段 C）：成绩单一行 → 补练（kit/mock.js），补练 × 回成绩单这一行 ---------- */
  /* 这道题落在补练题库的哪个 tag：408 unit 前两级、数学 topic 对讲次（Kit.mock.tagOf）；补练题库里没有这个 tag（如 L07）返回 null */
  const tagOf = (q) => (q && Kit.mock && Kit.mock.can(q) ? Kit.mock.tagOf(q) : null);
  async function sameGo(id) {
    const r = M.card; if (!r || !Kit.mock || S.mock) return;
    const q = await qget(id), tag = tagOf(q); if (!tag || M.card !== r) return;
    const u = String(q.unit || '').match(/^[a-z]+-(\d+\.\d+\.\d+)/);   // 三级小节相同的补练题排前面（同 mock.js 讲解页入口）
    M.row = id; stopPoll(); solClose();
    S.exam = false; $('#app').classList.remove('exam', 'card'); A.closeAll();   // 成绩单这层收起（M.card 留着），补练叠在讲解上面
    M.inMock = true;
    await Kit.mock.start(tag, { sub: u ? u[1] : null, back: () => { if (M.inMock) { M.inMock = false; back(); } } });
    if (!S.mock && M.inMock) { M.inMock = false; back(); }   // 补练没开起来（题库没取到）：回成绩单
  }

  /* ---------- 看图层 #exSol（阶段 C）：题目包的题没有讲解页，看原题图和官方解析图。上下滑；点一下放大 / 还原，双指缩放（同右边原卷图） ---------- */
  const sv = $('#exSol'), svPg = $('#exSolPg'), svIn = $('#exSolIn');
  /* 这题有没有结果：有作答记录，或本机哪份交过卷的作答里判完了 */
  const doneQ = (id) => !!lastRec(id) || Object.values(E.runs).some((r) => r && r.state !== 'doing' && r.ids.includes(id) && DONE.includes(((r.res || {})[id] || {}).r));
  function solView(id, withSol, dk, nav) {   // dk：成绩单点开的，这次作答这一题的草稿纸（draft.js v19 的 draftSol）；nav：v11 从成绩单进的，带换题钮和"这题我做得怎样"
    const b = BK[id], q = b && bankQ(id); if (!q) return false;
    const im = (f) => `<img src="${esc(b.base + f)}" alt="" draggable="false">`;
    const rv = !!(nav && M.card && M.card.ids.includes(id));
    $('#exSolT').textContent = U('ui.mod.' + b.mod) + ' · ' + A.yrName(b.year) + ' · ' + labelOf(b.mod, id);
    svIn.innerHTML = `<p class="exscap">${esc(U('ui.exam.solQ'))}</p>${im(q.scan)}`
      + (rv ? `<div class="rvbox insol">${boxHTML(M.card, id, q)}</div>` : '')   // v11：原题和官方解析之间放"这题我做得怎样"
      + (withSol ? `<p class="exscap">${esc(U('ui.exam.solA'))}</p>${im(q.sol)}` : `<p class="exsnote">${esc(U('ui.exam.solLater'))}</p>`);
    svUnzoom(); svPg.scrollTop = 0; svPg.scrollLeft = 0;
    sv.classList.toggle('ink', !!dk); S.draftSol = dk || null;
    sv.classList.toggle('rv', rv); M.sol = rv ? id : null; if (rv) paintNav(id, 'sv');
    sv.classList.add('on');
    return true;
  }
  function solClose() { if (!sv.classList.contains('on')) return; sv.classList.remove('on', 'ink', 'rv'); M.sol = null; S.draftSol = null; svIn.innerHTML = ''; svUnzoom(); }
  svIn.addEventListener('click', boxClick);   // v11：那一块里的思路分析钮、缩略图
  let SZ = 1;
  function svZoom(z, x, y) {
    z = Math.max(1, Math.min(4, z));
    const b = svPg.getBoundingClientRect(), ox = x - b.left, oy = y - b.top;
    const fx = (svPg.scrollLeft + ox - svIn.offsetLeft) / (svIn.offsetWidth || 1), fy = (svPg.scrollTop + oy - svIn.offsetTop) / (svIn.offsetHeight || 1);
    SZ = z; svPg.style.setProperty('--z', z); sv.classList.toggle('zoomed', z > 1.01);
    svPg.scrollLeft = svIn.offsetLeft + fx * svIn.offsetWidth - ox; svPg.scrollTop = svIn.offsetTop + fy * svIn.offsetHeight - oy;
  }
  function svUnzoom() { SZ = 1; sv.classList.remove('zoomed'); svPg.style.removeProperty('--z'); }
  let stp = null, spin = null;
  svPg.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('.rvbox')) { stp = null; return; } stp = stp ? Object.assign(stp, { multi: true }) : { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });   // v11：点在"这题我做得怎样"上不放大
  svPg.addEventListener('pointerup', (e) => {
    const T = stp; stp = null; if (!T || T.multi || T.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - T.x, e.clientY - T.y) > 10 || performance.now() - T.t > 300) return;
    svZoom(SZ > 1.01 ? 1 : 2.2, e.clientX, e.clientY);
  });
  svPg.addEventListener('pointercancel', () => { stp = null; });
  svPg.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { spin = { d: dist(e.touches), z: SZ }; stp = null; } }, { passive: true });
  svPg.addEventListener('touchmove', (e) => { if (!spin || e.touches.length !== 2) return; e.preventDefault(); const [x, y] = mid(e.touches); svZoom(spin.z * dist(e.touches) / (spin.d || 1), x, y); }, { passive: false });
  svPg.addEventListener('touchend', (e) => { if (e.touches.length < 2) { spin = null; if (SZ < 1.05) svUnzoom(); } });
  $('#exSolX').addEventListener('click', solClose);
  /* 抽屉格子、薄弱点里点题目包的题（shell.js 的 tryOpen 转过来）：做过的（有结果）出原题 + 解析，还没做过的只出原题，免得先看到答案 */
  const viewBank = (id) => solView(id, doneQ(id));
  /* 还有等判卷的题：每 8 秒取一次这份作答，有新结果就地更新；还有图没传上的，隔 25 秒补传一次 */
  function poll() {
    stopPoll();
    M.pollT = setInterval(async () => {
      const r = M.card; if (!r || !S.exam || !(hasWait(r) || (r.anaWait || []).length) || r.subPending) return;   // v10：还有题要写思路分析的也接着取
      if (needPic(r).length && Date.now() - M.lastUp > 25000) upload(r.run);
      else if (dvNeed(r).length && Date.now() - M.lastDv > 25000) dvUpload(r.run);
      const x = await api('exam/run?run=' + encodeURIComponent(r.run)); if (x.ok) { const w = M.watcher && M.watcher.online; if (!adopt(x.data, false) && M.card === r && (M.watcher && M.watcher.online) !== w) paintCard(); }
    }, 8000);
  }
  function stopPoll() { clearInterval(M.pollT); M.pollT = 0; }

  /* ---------- 开机：讲解起来以后，先对一遍电脑（最多等 4 秒，审查 ⑧），做题屏上次开着就回到那一题；再补传没传上的图 ---------- */
  (async () => {
    if (S.quiet) return;
    for (let k = 0; k < 100 && document.documentElement.dataset.ready !== '1' && !$('#app').classList.contains('none'); k++) await new Promise((r) => setTimeout(r, 200));
    if (S.quiet) return;
    const c = E.cur;
    await Promise.race([reconcile().catch(() => false), new Promise((r) => setTimeout(r, 4000))]);
    if (!S.exam && c) {
      let r = E.runs[c.run];
      if (r && r.state === 'dropped') r = doingOf(r.paper);   // 这份在别处被并掉了：接着做留下的那份
      if (r && r.state === 'doing') enter(r, r.run === c.run ? c.i || 0 : r.cur || 0); else { E.cur = null; persist(); }
    }
    upAll();
    setInterval(() => { pushAll(); upAll(); }, 25000);
  })();

  window.Kit = window.Kit || {};
  Kit.exam = { bar, click, start, enter, exit, back, openCard, closeCard, submit: () => askSubmit(), E, M, DEMO, reconcile, push, upload, dvUpload, markOpen, MK, prune,
    go, nextQ, prevQ,   // v11 回看换题（shell.js v45：讲到最后再往下走调 nextQ）
    isBank, bankQ, view: viewBank, solView, solClose, loadBank, BK, sameGo,   // 阶段 C：题目包（shell.js 的 pool / tryOpen / 薄弱点用 isBank、bankQ、view）
    busyDrafts: () => Object.values(E.runs).filter((r) => r && r.draft && (r.state === 'doing' || r.subPending || (['submitted', 'grading'].includes(r.state) && needPic(r).length) || dvNeed(r).length)).map((r) => r.draft),   // v7.1（draft.js 用）
    _t: { snapQ, snapPick, prep, fixSel, CACHE, takeOrphan, sureSig, applyRes, adopt, pgFor, inkOf, scoreOf, totalOf, dvNeed, paintCard, notOk, nbr, rowSt, exact, longX, ppOf, cutPP, picUrls, tlSel, tlClamp } };   // _t：验收脚本用
  loadBank();
})();
