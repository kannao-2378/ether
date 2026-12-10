# GitHub与阿里云部署

## 2026-12-10 复习判定调整：已认识一次走、模糊改期重学（已部署）

- 改动：`backend/user_courses.py` 的 `_next_state` 与取题队列。已处于 `remember` 的条目下次复习点一次「认识」即按 `plan['memory']` 推进一档，当天不再重现；点「模糊」改写 `status='relearning'`、`due_day=memory[0]`（默认2天后），当天不排回，到期后仍需两次「认识」确认，之后恢复一次推进。
- 队列：去掉当天 fuzzy 重排分支与窗口中的 fuzzy 当天计入；兜底队列保留 `due_day<=今天`，今天已离场条目不会再次发出。新学项、熟悉/迁移逻辑不变；`same-day-exit-remember` 默认仍为2；`fuzzy-review-days`、`relearn-review-days`、`same-day-exit-fuzzy` 仅保留兼容旧设置。
- 隔离验证（临时目录 SQLite，不触碰真实/线上库）：已认识单词一次通过（间隔档 1→2，+10 天）且当天不再出现；模糊后当天和次日均不出现，改期日出现并需两次「认识」，之后一次推进（+5 天）；新学项仍需两次「认识」并从 2 天起；句子与 focus/搭配同样一次通过。本地与服务器部署后各跑一次，均 PASS。
- 代码备份：`/opt/pels/.before-remember-exit-20261210/user_courses.py`，sha256 `9BA5EA2D0E7148598116B056343F23E8EF8C50F8C5698EFBB4A11C9A4D7877D8`。
- 部署：线上 `/opt/pels/backend/user_courses.py` 35,493 B，sha256 `26FC505FFD258A55443E28BB66EA949782B5DE4CCE5D1FBF52C89FCA4D5F1905`；`py_compile` 通过，`systemctl restart pels-english`。
- 线上验证：`pels-english` active、NRestarts=0；本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；journal 无异常。未改学习数据库，未推送 Git。
- 未覆盖：未在已登录浏览器逐题点击线上真实条目；行为以部署文件哈希与服务器临时库脚本核对。

## 2026-11-09 自评按钮改为「最高档 → 认识 → 模糊」（已部署）

- 学习卡 `memo-ratings`：单词/词块依次为「熟悉 / 认识 / 模糊」，句子、迁移案例、规则、语法、搭配为「迁移 / 认识 / 模糊」；`kbd` 提示跟随按钮，仍是 1=最高档、2=认识、3=模糊。
- 词典「当前状态」编辑器 `item-state-actions` 同步为同一方向。
- 两处都按键值判断状态，不依赖位置：`aria-pressed={selectedFeedback===v}` / `draft===v`、`feedback-selected` 勾选、回看态 `last_confidence`、切换题目时 `setConfidence('')` 复位均未改动。
- CSS 检查：`.memo-ratings` 无 `:first-child`/`:nth-child`/`flex-direction:row-reverse`；仅 `button:last-child{border-right:0}`，与顺序无关。词典编辑器同样无位置选择器。未改样式。
- 构建产物 `index-DMKxqTPJ.js` 238,578 B sha256 `DBC40E1B2F2DEF22737E1AF7E7AAC25BB8177A1DE3631147EA793DAAE9CCFC6B`；`index.html` sha256 `CF5E2BFEE68AB776C547DCE54CD888A2C46BF25833BEF415E817A60EA7A47E59`；CSS 未变。
- 线上 `/eng/` 200 且引用新 JS，JS 200（238,578 B），`/eng/api/health` 200，服务 active。
- 线上 JS 中数组顺序（即 DOM 顺序）：`["familiar","熟悉","1"] → ["remember","认识","2"] → ["fuzzy","模糊","3"]`；非单词类 `["transfer","迁移","1"] → ["remember","认识","2"] → ["fuzzy","模糊","3"]`；词典编辑器 `["familiar","熟悉"] → ["remember","认识"] → ["fuzzy","模糊"]`。
- 未覆盖：未登录线上浏览器，未在真实卡片上点击三档按钮复验（以构建产物与代码路径核对）。

## 2026-11-09 轮播窗口 rotation-window（已部署）

限制「同时参与循环」的题量：窗口满了就只在本批内循环，不引入新内容；有人真正离开窗口才补入。默认 12 条，0 或留空 = 不限制。

### 窗口口径

- 不计入：`new`（还没学）、已推到未来到期日的复习条目、当天模糊次数已用完（`fuzzy_today>1`）的条目。
- 计入：`learning`（已引入未自评，含当天第一次「认识」）、`fuzzy`（当天还能重练）、`remember` 在当天重练阶段（`due_day<=今天`）、以及到期日已到或逾期的条目。

### 取题位置与两条路径

`backend/user_courses.py` 的 `next_item(...)`：

1. 进函数先算 `window_count(c,day)`；`window>0` 且 `count>=window` 记为「满」。
2. 主查询在原 SQL 外层追加 `AND (窗口口径)`（`scope`）：窗口满时候选只留在窗口内；未满时 `scope` 为空，与旧行为一致。每日新学上限仍在同一查询里，两者取更严。
3. 主查询为空且窗口已满时走兜底：从窗口成员按 `repeat_after_no,created_at,组序,题序` 取一条，避免条目都在等「隔几道题」的间隔时无题可出。腾出位置后主查询自然恢复取新内容。

### 前端与接口

- `ReviewRhythm.tsx` 增加「轮播窗口 · 同时循环的题量」输入（0–100，0 或留空=不限制），并入 700ms 防抖保存、「恢复默认」；「当前生效」追加「轮播窗口：N 题 / 不限制」。
- `app.py` `get_settings()` 默认 `rotation-window=12`；`save_settings` 校验 0–100 的整数；四个 `next_item` 调用点都传入 `settings.get('rotation-window')`。

### 隔离验证

- 默认 12；`0` 关闭限制；`101`、`-3` 回退 12。
- 12 条全标模糊后连续取题只出现在这 12 条内，满窗状态下作答 24 次没有引入新内容；窗口改 0 后立刻返回第 13 条。
- 一条评「认识」离开窗口后立刻返回新内容；窗口内条目全部推到未来日期后立刻补入新内容，不出现无题可取。
- 内容正好 12 条 / 不足窗口大小时按实际数量取题，不报错。
- 窗口=5、5 条全模糊后取题 20 次只在这 5 条内。

### 线上写入与部署

- 快照 `/var/lib/pels/before-rotation-window-20261109.db`。`app_settings` 写入前无 `rotation-window`，写入后 `rotation-window=12`；其余键值不变（`fuzzy-repeat-min` 保持用户已改的 3）。
- 前端 `index-CGvRUYqF.js` 238,578 B sha256 `879546960F2DE17A01185078DEA2582B4099AA02CC6318D064419C46BFB5C5E0`；`index-DhL2hLse.css` 未变；`index.html` sha256 `F768543B6CED20FA7CB63CDABA15347D8A2307E70037102E767238B9F3C37309`。
- 后端 `app.py` sha256 `9F7C939574C04EFEE2E59EF7E7C1FE0FE91EEF78D7BCD38B2EEC295B5FFFD6D2`、`user_courses.py` `0D1611673EB478F1D2126047405DD83CF212F4AAC6A036C66DC1EEC8BE045594`，`py_compile` 通过，`systemctl restart pels-english`。
- 备份目录：`/var/www/pels-static/.eng-before-rotation-window-20261109`、`/opt/pels/.before-review-rhythm-20261109/`。
- 线上 `/eng/` 200 且引用新 JS，JS 200（238,578 B），`/eng/api/health` 200，服务 active；journal 显示 `GET /api/settings`、`POST /api/user-courses/answer`、`GET /api/user-courses/summary` 均 200。
- 未覆盖：线上未登录无法直接读取 `/api/settings` 返回值（以库内实际值与代码默认值核对）；未在已登录线上浏览器逐条演练窗口行为。

## 2026-11-09 复习节奏可配置（已部署）

把原先写死在 `backend/user_courses.py` 的复习间隔做成 `app_settings` 配置。默认值与旧行为逐项等价，不改设置则行为不变；每次请求现读，保存即生效，无需重启。

### 配置项与默认值

| 键名 | 含义 | 默认 | 取值范围 |
| --- | --- | --- | --- |
| `fuzzy-review-days` | 模糊：隔几天再练 | `1` | 整数 1–60 天 |
| `fuzzy-repeat-min` | 模糊：当天隔几道题再出现（最小） | `2` | 整数 0–60 |
| `fuzzy-repeat-max` | 模糊：当天隔几道题再出现（最大） | `4` | 整数 0–60 |
| `review-gaps-remember` | 认识：复习间隔序列 | `2,5,10,30,90,120` | 逗号分隔正整数，1–12 个，严格递增，末段循环 |
| `review-gaps-transfer` | 熟悉/迁移：复习间隔序列 | `10,30,60,90,120` | 同上 |
| `relearn-review-days` | 熟悉/迁移 降档（relearning）后隔几天 | `1` | 整数 1–60 天 |

### 每个设置生效的代码位置

- `backend/user_courses.py` `review_plan(settings)`：唯一解析入口。`parse_gaps` 校验序列（非数字、非正、非递增、数量越界时整条回退默认），`_whole` 校验整数项，`fuzzy-repeat-min>max` 自动交换。
- `_next_state(...)`：认识档用 `plan['memory']`（首档即 2 天，原写死 `due_string(d,2)`）；熟悉/迁移档用 `plan['transfer']`，末段取最后一个值循环；模糊 `due=d+fuzzy_days`；relearning `due=d+relearn_days`；`repeat_after=event_no+_repeat_gap(...)` 只用于模糊与当天重练。
- `introduce(...)`：首次引入写 `repeat_after_no`，改用 `_repeat_gap(item_id,plan)`（原 `2+(sum(item_id)%3)`）。
- `_repeat_gap(item_id,plan)`：`min + sum(utf-8)%(max-min+1)`，min==max 时恒为 min。
- `next_item(...)`：WHERE 增加「当天模糊重练」分支（`seen_day=:d AND status='fuzzy' AND repeat_after_no<=:n AND fuzzy_today<=1`）。模糊 due 改成「隔几天」推到未来后，没有这条分支当天就不会再出现。
- `backend/app.py` 四个调用点现读设置并传 plan：`/api/user-courses/introduce`、`feedback_user_course`、`/api/user-courses/answer`、`overwrite_user_course`，均为 `user_courses.review_plan(study_settings(c))`。
- `app.py` `get_settings()` 增加上述 6 个默认键；`save_settings` 增加校验（序列：1–12 个、1–3650、严格递增，否则 422「复习间隔必须严格递增」等；整数项范围校验）。非法输入不入库、不覆盖已有值。
- `summary` 的 `due` / `due_items` 口径补回当天 `status='fuzzy'` 条目，保证默认值下统计数字不变。
- 前端新增 `frontend/src/ReviewRhythm.tsx`（设置页「复习节奏」）：6 个受控输入、700ms 防抖 + 显式「保存」按钮、就地错误提示且不保存、「恢复默认」写默认值并立即保存、常驻「当前生效：…」；`settings.tsx` 挂到键位设置与测试模式之间；`style.css` 增加 `.rhythm*` 样式；`UserCoursePlan` 明细文案由「到期」改为「下次复习」。

### 无法参数化的部分

无遗留写死值。一处易误解：「当天隔 2–4 道再出现」由后端 `repeat_after_no`（`event_no+gap`）与 `fuzzy_today<=1` 控制，不在前端队列；本轮已把它参数化，并补上当天模糊重练的取题分支。

### 改值 → 立即生效 → 恢复默认（隔离库 + 本地 API）

- 默认：认识 +2 天、末段 120 循环；模糊 +1 天且 gap 2–4；relearn +1；transfer +10；15 条断言全部 PASS。
- 改为 `review-gaps-remember=1,3,7` → 首次认识 +1 天；`review-gaps-transfer=5,9` → +5；`fuzzy-repeat-min/max=5/5` → `repeat_after_no=event+5`；`fuzzy-review-days=3` → 模糊 due +3；`relearn-review-days=4` → +4。`POST /api/settings` 200，下一次请求即按新值计算。
- 非法 `5,2`（非递增）→ 422「复习间隔必须严格递增」，`GET /api/settings` 仍为上一次合法值，未被覆盖。
- 「恢复默认」→ `POST` 六项默认值 200，读回 `2,5,10,30,90,120` / `10,30,60,90,120` / 2–4 / 1 / 1。

### 构建与部署

- 前端：`index-CMLzoQIT.js` 238,210 B sha256 `0B2B8C0220C21480BDA3C5F64D953650E229A6B2D6DDC582437049157EA7652B`；`index-DhL2hLse.css` 86,820 B sha256 `E521558126E6E205786D960270C81B44EC573C461D57ABDA84E7ABCCB936851A`；`index.html` 931 B sha256 `C13B6029E90E65B2E61D636D1CBF780955707AF8D01CA3B34DCF888D236EA17E`。
- 后端：`app.py` 102,861 B sha256 `9B9A4942ED19576AE4AC8A7BC91114152BAA974141456E0BDE15A1F35B79EACD`、`user_courses.py` 25,598 B sha256 `AA536E50C249A7ABF2B254061076B753B384C52DA57F586102660DE4C740BEE5`；旧文件备份 `/opt/pels/.before-review-rhythm-20261109/`，`py_compile` 通过，`systemctl restart pels-english`。
- 静态旧目录：`/var/www/pels-static/.eng-before-review-rhythm-20261109`；线上 `assets` 只保留新两个文件。
- 线上验证：`/eng/` 200 且引用新 JS/CSS，二者 200 且字节数与构建一致；`/eng/api/health` 200；`pels-english` active（127.0.0.1:8010），journal 无异常。

### 验证范围

本地独立数据目录 + 本地 API 全部通过。线上未登录时 `/api/settings`、`/api/user-courses/*` 均 401，因此未在已登录线上浏览器复验保存；「恢复默认」按钮的浏览器点击未成功（滚动/视口问题），改由同一 `POST /api/settings` 路径验证。未改 `learning.db` 数据，未跑仓库全量测试，未推 Git。

## 2026-11-09 每日额度默认 50/50 与进度统计口径

按用户决定，每日额度默认值由 30/10 改为 50/50，并把进度统计从 `x/y` 改成三个独立数字。

默认值改动位置：

- `backend/app.py` `get_settings()`：`daily-review-limit` 30→50、`daily-new-limit` 10→50（未落库时的回退值；`study_settings()` 基于它叠加当天加学额度）。
- `backend/scheduler.py` `select_next()` 形参默认值：`review_limit=30,new_limit=10` → `50,50`（正常调用由 app 显式传参，此处只作兜底）。
- `frontend/src/DailyLimits.tsx` `DEFAULTS`：`{review:50,new:50}`，用于首屏未读到设置前的输入框与「当前生效」显示。
- 未改 `context_engine.pick()` 的 5/5：那是上下文题内部的小额度，不是每日上限设置。

线上写入（用户已明确授权改真实配置）：先导出快照 `/var/lib/pels/before-daily-defaults-20261109.zip`（1 个成员，`testzip()` 无错），再只写两行。写入前 `app_settings` 里 `daily-%` 为空；写入后 `daily-review-limit="50"`、`daily-new-limit="50"`，其它键（`courses-cleared-v1`、`interface-theme`）保持原值。`GET /api/settings` 未登录返回 401，其取值逻辑就是「默认值 + `app_settings` 覆盖」，因此这两行生效后返回 50/50。

进度统计口径（`GET /api/user-courses/summary`，前端不再显示 `x/y`）：

- `due`：`due_day<=今天` 且状态不是 `new`/`done` 的条目数（含此前逾期）；`overdue` 单列此前逾期数。
- `review_done`：今天有学习事件且首条事件早于今天的条目数，即「今日已复习」。
- `review_limit` / `new_limit`：设置的每日上限。
- `unlearned`：仍为 `new` 的条目数，即「待学」。
- `new_done`：今天首次引入并已自评的条目数，即「今日已新学」。
- 新增 `due_items`：与 `due` 同口径的明细（`item_id`/`answer`/`item_type`/`status`/`due_day`），最多 50 条，供页面列出具体待复习词句。

前端 `UserCoursePlan.tsx` 改为独立计数项（待复习 / 今日已复习 / 复习上限 / 待学 / 今日已新学 / 新学上限 / 今日已完成 / 课程内容），加一行文字汇总「待复习 6 · 今日已复习 0 · 复习上限 50；待学 678 · 今日已新学 12（上限 50）」，并新增「待复习条目」折叠清单。`UserCourseProfile.tsx` 同步去掉 `0/30`、`11/10` 写法。

死代码清理：`frontend/src/Plan.tsx` 除自身外无任何引用（仅历史文档提到），已删除；`DailyLimits` 仍由 `UserCoursePlan` 使用，构建通过。

线上只读实算（2026-11-09 部署完成后读取，`learning.db` 只读 URI）：待复习 6（逾期 0）、今日已复习 0、今日已新学 12、剩余未学 678、课程内容 690、今日学习事件 23；状态分布 `new 678 / fuzzy 5 / learning 1 / remember 4 / familiar 2`。6 条待复习全部到期日 2026-11-09：friend、station、morning、early、good（`fuzzy`），以及句子「I meet my good friend at the station every morning.」（`learning`）。数字随用户当天继续学习而变，前一次读取为待复习 7、今日已新学 11。

构建与部署：`npm run build --prefix eng-app/frontend -- --base=/eng/`（含 `tsc --noEmit`）通过，`index-D25kGgdt.js` sha256 `258E1F29EA1BB38046CFF6B6C37929DBF0D95081BA815E60F7C2434FD143100B`、`index-CMqfM_aI.css` sha256 `DE7CB5AFBC02C53E8B624285AD98B39D6EF5FACDAE8BE31EB39A314117B2BE68`。后端 `app.py` sha256 `920478304F3F28FBC3A09B17739E933CAC48BF8BDD0A3BB4A32C725F1E0E7B91`、`scheduler.py` sha256 `2DD0E589E6E165AA0E1662356158E6D3D9F1C94BAF09AABEE2A176DDCC0F9571`，旧文件备份在 `/opt/pels/.before-daily-defaults-20261109/`，`py_compile` 通过。静态页替换后旧目录为 `/var/www/pels-static/.eng-before-dailylimits`（上一轮备份已被本轮覆盖，属同一路径复用）。

验证范围：本地独立数据目录启动前后端，页面显示 6 个独立计数、无 `x/y` 拼接、待复习清单列出两条 fixture 及其到期日，额度输入显示 50/50；`GET /api/settings` 在空库下返回 50/50。线上 `/eng/`、新 JS/CSS 均 200，`/api/health` 200，`pels-english` active（监听 127.0.0.1:8010），未登录 `/api/user-courses/summary` 为 401。未在已登录线上浏览器复验页面，未跑后端全套测试。

## 2026-11-09 学习计划页每日额度编辑修复

用户反馈「学习计划」页看不到每日复习/新学上限（50/50）。定位结果：输入组件是 `frontend/src/DailyLimits.tsx`，此前只在 `frontend/src/Plan.tsx` 中被渲染，而 `Plan.tsx` 没有被任何模块 import（死代码）；`main.tsx` 的「学习计划」标签实际渲染 `UserCoursePlan.tsx`，该组件只有计数没有输入。因此自定课程（`user_course`）计划页从未出现这两个输入，与课程模式、`testMode`、登录态都无关。

修复：`UserCoursePlan.tsx` 顶部加入 `<DailyLimits/>`；`DailyLimits.tsx` 改为受控输入（`value` + `onChange`），输入后 700 毫秒防抖保存，另加显式「保存」按钮，保存成功后显示「已保存 · 当前生效：复习 X · 新学 Y」，并常驻一行「当前生效」；失败时显示原因且保留草稿。`app_settings` 的 `daily-review-limit`/`daily-new-limit` 仍是原字段，`POST /api/settings` 一次提交两个键并把返回值回填。保存成功派发 `settings-status` 事件，`UserCoursePlan` 据此重新读取 `/api/user-courses/summary`，使「复习 x/上限」「新学 x/上限」立即变化；`DailyOverview` 的既有监听同时受益。`Plan.tsx` 当时保留未删，同日后续已删除（见上一节）。

`npm run build --prefix eng-app/frontend -- --base=/eng/`（含 `tsc --noEmit`）通过：`index-INTBZxOX.js` sha256 `5EC75DF7C3F8FC24B17512727BE6FCFA8C06072749AA3AAB2BEB03B526B85A55`、`index-BHcDxpH7.css` sha256 `A38E5DDDF91B620612BB6A81467F1C96A1E8179C646FAD9D10897D4DADBAC076`。已上传到 `/var/www/pels-static/eng`，旧静态目录保留在 `/var/www/pels-static/.eng-before-dailylimits`。

验证：本地用独立数据目录 `\.tools\tmp-dailylimits-data`（已删除）启动后端与 vite，浏览器在 `#/plan` 输入 50/50 后不点保存，约 3 秒内出现「已保存 · 当前生效：复习 50 · 新学 50」，计数变为 `/50`；刷新后仍为 50/50，`GET /api/settings` 返回 50/50。公网 `/eng/`、新 JS/CSS 均 200，`pels-english` active。线上 `app_settings` 目前仍无 `daily-*` 行（生效值仍为默认 30/10），需要在页面里重新设置一次才会写入 50/50；本次未改动真实学习数据，也未做已登录线上浏览器验收。

## 2026-11-08 自定课程页面读取修复（63bd522）

`GET /api/user-courses/{course_id}` 曾排在固定路径 `/summary` 和 `/next` 前面，FastAPI 将它们当作课程ID，导致学习计划和今日学习返回“课程不存在”。现把详情路由移到固定路由之后。词典导入组件也改为进入页面时读取已导入课程、导入成功后刷新列表，并可展开查看课程 JSON。

发布目录的 `Study` 已传 `initial` 资料，但 `KnowledgeContent` 类型接口未接收该参数；同步了对应组件实现。`npm run build -- --base=/eng/`（包含 TypeScript 检查）通过。63bd522已部署阿里云；数据快照 `/var/lib/pels/before-course-visibility-63bd522.zip`，旧后端 `/opt/pels/.before-course-visibility-63bd522/backend/app.py`，旧静态页 `/var/www/pels-static/.before-course-visibility-63bd522/eng`。本次不改学习数据库。

部署后 `pels-english` active，本机health、公网 `/eng/`、`/eng/api/health` 及新JS/CSS均通过（200）。未运行测试，也未做已登录浏览器中的业务流程验收。服务器Git工作区原有 `portfolio/index.html` 修改保持不动。

## 2026-11-08 foundation 30组课程导入（d7179e1）

将 `backend/resources/foundation_30_groups_course.json` 的生成器字段适配到自定课程格式，修复导入写库参数名错误，并随提交保存原始课程资源。整份校验通过：30组、205词、595个学习项。原课程 JSON 未改写；来源题目缺少 `needs_review` 时按待复核处理。

已导入本地 `backend/data/learning.db` 与阿里云 `/var/lib/pels/learning.db`，各新增1门课程、30组、595题及595条new状态。导入前本地快照 `.tools/import-snapshots/local-before-foundation-20261108.zip`；云端快照 `/var/lib/pels/before-foundation-course-20261108.zip`（600权限，CRC和SQLite quick_check均ok）。本地快照中58张既有表逐行保持；云端快照对比67张既有表，除预期变化的 `user_courses`、`user_course_groups`、`user_course_items`、`user_learning_state` 外其余表无变化。云端answers、feedback_events、progress、memory_states、review_queue导入前均为0行。

后端和原始课程资源已同步到GitHub及 `/opt/pels`；旧 `user_courses.py` 回滚副本为 `/opt/pels/.before-foundation-course-d7179e1/user_courses.py`。`pels-english` active，服务器本机health 200，公网 `/eng/` 与 `/eng/api/health` 返回200，未登录 `/eng/api/profile` 返回401。测试未运行；未做登录后的导入页面/答题验收。今后项目部署同步默认包括阿里云，除非用户另行说明。

## 2026-11-08 清空课程与学习数据

用户发现删库后启动又显示课程，原因是启动初始化会从代码资源自动写入基础课程、批量课程与主线课程。已在本地 `backend/app.py`、发布工作区 `eng-app/backend/app.py` 与线上 `/opt/pels/backend/app.py` 增加数据库标记 `courses-cleared-v1` 检查：标记存在时跳过内置课程/词典课程初始化；不清除以后由用户新增的内容。线上 `learning.db`、`testing.db` 及本地对应库均清空全部表行，仅保留标记；学习课程、单元、词项、目标、答案、反馈、记忆状态和设置计数为0。表结构保留。

阿里云 `/var/lib/pels` 下7个仅含 `learning.db` 的部署快照及 `/var/backups/pels` 两份常规ZIP备份已按用户明确批准永久删除；本地 `学习数据备份` ZIP已清空；音频缓存清除。auth.db、登录配置、代码内课程资源、公共共享语料和词典参考数据库保留。线上服务重启后 active，health 返回 ok；本地/线上数据库 integrity_check 均为 ok；重启后课程与学习行数仍为0。未跑课程回归测试；此次远端改动直接写入运行目录，尚未推送Git。

## 2026-11-08 仪表盘接口500修复上线（42d155a）

根据用户提供的阿里云日志，`GET /api/dashboard` 在 `backend/response_cache.py` 的 `cached()` 抛出 `IndexError: tuple index out of range`，而 `/api/settings` 持续返回200，`pels-english` 进程为active。根因是SWR后台刷新线程写入缓存元组时使用3项 `(ttl截止, value, version)`，而普通请求和过期判断需要4项 `(ttl截止, value, version, 创建时间)`；命中后台刷新的过期/失效缓存时读取 `hit[3]` 即500。修复已提交并推送 `42d155a`，部署到阿里云 `/opt/pels/backend` 并重启服务。部署前一致性快照 `/var/lib/pels/before-cache-fix-42d155a.zip`，旧后端保留在 `/opt/pels/.before-cache-fix-42d155a`。验证：服务active、本机health `{"status":"ok"}`、HTTPS `/eng/` 200、未登录profile 401；当前已登录浏览器重新连接后仪表盘正常显示。重启后首次health探测发生在应用启动完成前而失败，查看日志确认启动完成后复测通过。未改动真实学习数据、密码或Nginx；服务器Git工作区未提交的 `portfolio/index.html` 修改保持原样。验证范围：未运行测试。

## 2026-11-08 知识说明即时显示（c175163）

学习题的 `/next` 已预取完整知识资料，但Study没有把已取得的metadata传给KnowledgeContent，组件因此先显示“正在读取知识说明…”并等待第二个网络请求。现将metadata作为initial传入：本地资料立即渲染，`visible=true`请求仍在后台完成曝光记录及刷新。`npm run build -- --base=/eng/`（TypeScript检查和Vite生产构建）通过；静态资源部署到 `/var/www/pels-static/eng`，回滚副本 `/var/www/pels-static/.before-knowledge-fast-c175163`。HTTPS首页引用 `index-Dc6wchw4.js`，新JS/CSS均200，health 200，浏览器重新载入后学习页可用。只更新静态文件，未重启后端、未向真实学习库提交答题。

## 2026-11-07 手机白屏修复（4c765a3）

ec28b31上线的前端dist是本地`npm run build`产物，未加`--base=/eng/`，index.html引用`/assets/...`导致手机新加载白屏（旧页面不刷新则继续用缓存旧JS，掩盖了问题）。用户手机复现：nginx日志显示iPhone五次下载index.html但无JS请求。已用`npx vite build --base=/eng/`重建并上线4c765a3，线上index.html引用`/eng/assets/index-3YACp4bf.js`，JS/CSS均200。仅更新静态文件，未重启后端、未写数据库。正式构建必须带`--base=/eng/`（见deploy/README.md），本次事故原因是未按该规范构建。

## 2026-11-07 前后端缓存秒开版本上线

ec28b31已部署阿里云：服务端响应缓存（response_cache.py）、前端SWR读缓存、/api/next内联知识元数据。快照 /var/lib/pels/before-swr-cache-20261107-094827.zip（600权限）；回滚目录 /opt/pels/.before-swr-cache-20261107-094827（700）。整个backend与dist更新。

service active、health ok；HTTPS /eng/、新JS index-B0oDOtKy.js与CSS均200；未登录profile与词典/当日活动接口均401；原/kan/首页200。重启窗口内（约30秒应用启动）一次profile请求出现502，为启动瞬时现象，启动后直连复测正常。三个数据库quick_check均ok。改动与验证范围见38号说明；未向线上提交模拟答题。

## 2026-11-04 横线对齐静态修复

091a9d9已更新线上静态页，资源index-Csh3I7s9.js / index-BxnF4cJo.css。固定格子绘制横线，清除活动编辑器残留46px最小高度和自身边框，避免空格子基线及活动线高低跳动。移动尺寸检查输入前后各格矩形不变、同行底边一致，原焦点/逐词验证检查保持通过。未改中文题目、排课或后端。

静态页备份`/opt/pels/.before-underlines-20261104-201806`；首页及JS/CSS200、health正常，原作品集校验保持。只更新前端，未重启后端或写学习数据库。iOS真机效果未在模拟检查中冒充已验证。

## 2026-11-04 移动焦点与音节修复上线

4e74ec0（含7a14dc4、521d05a）已部署。前端实际资产index-Fdi7VSDd.js与index-DxxOj_uT.css，主线音节补齐版本2启用；旧复习卡只读元数据也可返回已有音节引用，未来新组合题创建时补引用。

最终备份`/var/lib/pels/before-keyboard-20261104-201222.zip`，回滚目录`/opt/pels/.before-keyboard-20261104-201222`。answers、feedback_events、progress、memory_states、questions、spelling_checks、review_queue、group_primary、composition_items九类原始行核对无改变或丢失，SQLite完整性ok，无伪造新掌握。当前课程选择保持，原有动态情境题保留。

首次上线核对脚本误把294固定题当成运行时动态题总数，已自动恢复代码与停服前快照；更正为保留更新前题目后重新部署成功，没有删除动态题来匹配计数。service active、health正常、HTTPS首页和新资源200、未登录profile401、原作品集校验一致。没有修改排课、FSRS或每日额度，未向线上提交模拟答案。

前端移动尺寸模拟验证保持同一输入节点、异步判词不意外失焦、错误色、缓冲、长按答案、键盘按钮、缩小/恢复视口及完整反馈。后端定向检查和生产构建通过；未声称iOS真机键盘动画已实测。实现与范围见30号说明。

## 2026-11-04 主线正式上线

用户授权上线后，运行代码770d6da已部署阿里云。启用`/etc/systemd/system/pels-english.service.d/mainline.conf`中的`PELS_MAINLINE_ENABLED=1`，默认新学路线已切换为`general-mainline`，实际登记148课题、294情境题，正式目录显示148项；不是只有测试入口。729目标仍不等于完整听说/开放能力认证。

一致性备份：`/var/lib/pels/before-mainline-20261104-191717.zip`（600权限）。原运行代码与静态页保留于`/opt/pels/.before-mainline-20261104-191717`。上线前另用最新云端快照在隔离临时目录试装。

停服备份后迁移核对：answers、feedback_events、progress、memory_states、questions、spelling_checks、review_queue、group_primary八类原始行均无丢失或改变；新知识项没有伪造掌握，SQLite完整性ok。service active、health正常，HTTPS首页及index-B6mUT8qJ.js/CSS均200，未登录profile401；原portfolio/index.html哈希保持。未向线上提交模拟答题。

仅增加课程启用drop-in，没有替换登录密码文件、Nginx或原网站后端。用户后续自行选择其他课程，重启不会再强行改回主线。真实iPhone键盘、发音与登录后的完整人工学习流程未在本轮冒充已验证。接入细节见29号说明。

## 当前已运行环境

| 项目 | 当前值 |
|---|---|
| 仓库/分支 | kannao-2378/ether，main |
| 仓库应用目录 | eng-app/ |
| 真主页 | https://kannao.top/kan/ |
| 英语入口 | https://kannao.top/eng/ |
| 服务器 | 阿里云 Ubuntu24.04，公网120.55.186.234 |
| 网站Git工作区 | /var/www/brand-portfolio |
| 运行代码 | /opt/pels/backend、scripts、deploy |
| 静态页面 | /var/www/pels-static/eng |
| 私人学习数据 | /var/lib/pels |
| 登录配置 | /etc/pels/english.env |
| 服务 | pels-english，运行用户pels |
| 后端监听 | 127.0.0.1:8010 |
| 原网站后端 | 127.0.0.1:8080，原/api/保持 |
| 主Nginx配置 | /etc/nginx/sites-enabled/brand-portfolio，实际目标在sites-available |
| 英语Nginx片段 | /etc/nginx/pels-eng.conf |

当前HTTPS server中已加入 `include /etc/nginx/pels-eng.conf;`。片段不是整个server配置，不要拿它覆盖原站。

Nginx把 /eng/api/ 代理到8010的 /api/，静态文件从独立root提供；/eng/assets/和/eng/用 ^~ 防止原站正则资源规则抢先。Cookie路径是/eng/。若修改前缀，构建BASE_URL、Nginx、Cookie和入口必须一同修改。

## 更新代码（在阿里云终端）

先确认最近备份成功；出现本地Git修改或合并冲突先停下检查，不用reset --hard抹掉。

```bash
cd /var/www/brand-portfolio
git status --short
git pull origin main
sudo cp -a eng-app/backend/. /opt/pels/backend/
sudo cp -a eng-app/scripts/. /opt/pels/scripts/
sudo cp -a eng-app/deploy/. /opt/pels/deploy/
sudo cp -a eng-app/frontend/dist/. /var/www/pels-static/eng/
sudo /opt/pels/.venv/bin/python -m pip install -r /opt/pels/backend/requirements-production.txt
sudo systemctl restart pels-english
sudo systemctl status pels-english --no-pager
curl -f http://127.0.0.1:8010/api/health
```

只改前端时仅需git pull和复制dist，不用重启后端。修改部署模板不会自动更新/etc里的已安装文件，需核对后明确复制、nginx -t或daemon-reload。常规更新不修改配置与数据。

## 验证

首页/kan/有英语入口，/eng/可登录；未登录的/eng/api/profile返回401；已登录答题保存、刷新继续、发音、设置、退出均正常。健康检查ok不等于所有业务流程都没问题。

## 首次部署与回滚

完整首次安装见 deploy/GITHUB.md。需要python3-venv、espeak-ng、pels系统用户、独立目录、密码配置、systemd和Nginx片段。线上不用Vite，不需要安装Node，不开放8010公网端口。

当前用户已完成首次部署，不能每次更新都重新建用户、生成密码或导入旧库。

仅代码有问题时，先备份，提取已知良好Git提交到临时目录再替换运行代码，重启服务验证；数据库结构变更后旧代码不一定兼容，不能只盲目回滚代码。恢复数据库见备份说明。原站曾备份到 /etc/nginx/sites-available/brand-portfolio.backup-20261101-145014；后续备份以实际文件为准。

本次没有配置GitHub Actions自动部署或Webhook。推送只是更新GitHub，阿里云仍由用户执行拉取与安装。

学习组版本必须复制整个backend目录，包括group_learning.py，不能沿用只复制app.py的简版命令。升级前用export_learning_bundle.py制作一致数据库快照；第一次启动建立组关系但保留旧答题和卡。


2026-11-01学习组发布提交：fe8a67b，已推送，未代用户部署阿里云。本地服务8000已重启、health通过；迁移前一致快照在.tools/pre-group-migration/20261101-194101，旧answers/feedback_events/progress全行对比未减少或改变。104项后端回归、60天随机模拟及393px页面端到端通过。线上更新：

```bash
cd /var/www/brand-portfolio && git pull origin main
sudo /opt/pels/.venv/bin/python /opt/pels/scripts/export_learning_bundle.py --data /var/lib/pels --output /var/lib/pels/before-groups-$(date +%Y%m%d-%H%M%S).zip
sudo cp -a eng-app/backend/. /opt/pels/backend/
sudo cp -a eng-app/frontend/dist/. /var/www/pels-static/eng/
sudo systemctl restart pels-english
sudo systemctl status pels-english --no-pager
curl -f http://127.0.0.1:8010/api/health
```

每步成功再执行下一步。上述迁移快照在数据目录，不属于滚动备份的两次保留策略；确认稳定后可人工归档。不要将数据目录纳入Git。

2026-11-01 19:46：用户授权后已通过admin SSH实际部署fe8a67b至阿里云。更新前快照：/var/lib/pels/before-groups-20261101-194626.zip（600权限）。服务active、health正常；HTTPS /eng/与新JS均200、未登录profile为401。原answers/feedback_events/progress与快照全行比较无丢失或变更，SQLite完整性通过。保留原portfolio/index.html未提交修改，未改Nginx或密码。未登录真实账号答题，避免制造学习记录。

2026-11-01：501cb21已部署本地及阿里云，新增只读当天学习和计划接口、日期查询及两页清单。107项隔离测试、393px排版通过。未修改调度规则、真实学习记录、密码或Nginx；保留原站未提交修改。

2026-11-01：0a34fa4已更新本地及阿里云；学习档案去掉当天内容清单，显示实际练习组数及去重内容分类计数。针对性测试、构建及服务健康检查通过，未改学习记录与调度算法。

2026-11-01 20:39：09b6437词典专项训练已在117项回归、隔离浏览器首次与重复6项专项全流程通过后部署本地及阿里云。云端快照/var/lib/pels/before-focus-20261101-203910.zip（600权限）；本地快照.tools/pre-focus-migration/20261101-203757。服务健康、新JS200、未登录专项接口401；原answers/feedback_events/progress对比均无丢失或改变，SQLite完整性通过。线上仅查询内容校验，未产生测试答题；保留原portfolio/index.html修改。

2026-11-01 21:07：78dc123查词预览与选择导入已更新本地及阿里云。123项测试、真实API查询与隔离浏览器选3项完整训练通过后部署。云端快照/var/lib/pels/before-lookup-20261101-210656.zip，本地.tools/pre-lookup-migration/20261101-210410。服务正常，服务用户离线参考查询11项无警告，新JS200、未登录查询401；原answers/feedback_events/progress与更新前比较均保留。新增公开资料缓存不是学习库，不备份进学习包。

2026-11-02：455c38d修复普通队列current[:12]误截断与回看组信息恢复，125项回归及线上快照隔离36次模糊回放、393px返回/刷新验证后更新本地和阿里云。云端备份/var/lib/pels/before-queue-fix-20261102-080413.zip，本地.tools/pre-queue-fix/20261102-080424；学习数据不重置，未向线上写模拟答案。原every day/learn English记录保留，组名与当前项显示分开。

2026-11-02 11:55：431b2d7 课程路线与复习分离已推送并部署本地及阿里云。133 项回归、60 天随机模拟及隔离393px连续答题通过。云端快照 /var/lib/pels/before-course-policy-20261102-115502.zip；本地 .tools/pre-course-policy/20261102-115439。上线后 answers、feedback_events、progress、memory_states 对比更新前均无丢失或改变，SQLite完整性通过；health正常，新JS200，未登录profile401。原portfolio/index.html校验一致。课程策略细节见17号说明；未向真实库提交模拟答题。

2026-11-02 21:48：689d5a9 句子词长横线与自动检查已推送并部署本地、阿里云。136项后端回归、10个前端用例、393px隔离浏览器和生产构建通过。云端快照 /var/lib/pels/before-sentence-input-20261102-214828.zip；本地 .tools/pre-sentence-input/20261102-214800。更新后 answers、feedback_events、progress、memory_states 与快照全行比较均无变化或丢失，SQLite完整性通过；health正常，新JS200，未登录profile401，作品集文件校验一致。真实设备声音及iOS键盘动画未在自动化环境中验证，音源没有改动。

2026-11-02 23:27：bcca6b7 统一课程编排已部署本地与阿里云。154项隔离测试、50组180次正向答题、60天1378次随机答题/151次迁移及393px浏览器通过。部署前用阿里云最新备份在临时隔离目录实际导入新代码并校验，才替换运行目录。云端快照 /var/lib/pels/before-unified-curriculum-20261102-232715.zip；本地 .tools/pre-unified-curriculum/20261102-232535。上线后 answers、feedback_events、progress、memory_states 与备份全行比较均无丢失或改变；SQLite完整性通过。服务健康、新JS200、未登录profile401，原作品集校验不变。已编排50目标；其他资料不再自动冒充新课，仍留词典/历史/专项。详见19号说明。

2026-11-02：a6d456e 拼写布局修复已更新本地及线上前端。430px深色/1280px浅色浏览器验证单词与句子横线、词性中文跨阶段一致、错误颜色、输入框坐标不变和横线间距，TypeScript/生产构建通过。线上JS/CSS200、health正常，原作品集校验一致。仅复制静态文件，未重启后端或写学习数据库，未修改课程和复习算法。

2026-11-03：3a96196 已推送 Git；中文区居中、旧短语材料先修及触摸看答案焦点修复。157 项隔离回归、50组180次答题、430px触摸焦点与草稿检查、生产构建通过。本地数据库已一致性备份并重启本地8000。阿里云部署被自动审批拒绝（缺少本轮明确上线授权），未执行生产覆盖或重启，等待用户确认。

2026-11-03 10:30：用户明确授权上线后，3a96196 已部署阿里云。更新前备份 /var/lib/pels/before-picture-peek-20261103-103026.zip（600权限）。后端启动约12秒后health正常、service active，新JS/CSS200、未登录profile401。answers、feedback_events、progress、memory_states 与备份全行比较均无改变或丢失，SQLite完整性ok，原portfolio/index.html校验一致。部署脚本末尾PowerShell额外CR空行报错发生在verified之后，未影响部署；另行检查服务正常。未向真实库提交测试答题，iPhone真机键盘动画待用户确认。

2026-11-03：e7fe18a 已推送Git（自动补空格＋真正迁移与示范回忆分离）。168项隔离后端回归、22前端用例、50组180次回放、430px真实API浏览器及构建通过。本地已备份并重启8000；health正常，answers/feedback_events/progress/memory_states 与备份全行比较无改变或丢失，SQLite完整性ok。新表teaching_exposures/question_trials随DB及JSON导出，旧派生迁移统计重算，原始历史及FSRS保留。用户本轮要求推送，未部署阿里云。上线必须整个backend与最新dist一起复制，先备份；此版本不是只替换前端。

2026-11-03：ccf91ea 模糊后连刷修复已推送Git并应用本地。仅7项针对性检查、暂停/恢复浏览器及构建，未跑全套。只调整当天新题选择及单项暂停提示，保留真实拼错修复与未答恢复，不改FSRS/上限/掌握判定。本地更新前已一致性备份，重启health正常；answers/feedback_events/progress/memory_states 与备份逐行比较无丢失或变化。未部署阿里云。

2026-11-03 21:02：用户明确要求更新阿里云后，ccf91ea（含e7fe18a）已部署。云端更新前备份 /var/lib/pels/before-transfer-order-20261103-210243.zip，权限600。整个backend及dist更新，service active、health正常，新JS/CSS200、未登录profile401；原portfolio/index.html校验一致。answers/feedback_events/progress/memory_states与备份全行比较无改变或丢失，SQLite完整性ok，两张新证据表已创建；仅派生迁移统计按新标准重算。部署脚本全部verified后最后exit 0受到PowerShell管道CR换行影响报错，已另行核对服务，不影响前面已完成的部署与验证。未执行全套测试，未向线上提交模拟答题。

2026-11-03：4f2d797 逐词拼写验证已推送Git并更新本地8000。5项隔离后端检查、430px逐词真实API输入/颜色/焦点/快速输入/最终保存浏览器检查和生产构建通过；未跑全套。本地更新前一致备份，health正常，answers/feedback_events/progress/memory_states与备份逐行比较无变化。新前端需要/check-word后端接口，部署时必须同时更新整个backend和dist。尚未部署阿里云。

2026-11-03：5585a97 记忆/迁移分轴及迁移题标题已推送Git并应用本地。9项assessment和7项档案相关检查、2个词典独立状态渲染用例及生产构建通过，未跑全套。本地已一致性备份并重启，health正常；answers/feedback_events/progress/memory_states 与备份逐行比较无变动。证据缓存版本3只重算派生统计，原FSRS不改。尚未部署阿里云；当前线上ccf91ea，线上33个新trial均为recall，课程仅8组15变式，覆盖不足未在本次补齐。

2026-11-03：beb39c0 50组迁移课程补充已推送Git并更新本地。合计165条变式/150个不同英文句子；新资源transfer_practice.psv需与整个backend一并部署。7项针对性检查通过（未跑全套）；线上一致性快照的隔离试装确认17组已有可用真正迁移，完成当前未答题后下一题为transfer。快照仅用于隔离验证，未覆盖真实库，临时数据库已清理、保留汇总。原answers/feedback_events/progress/memory_states不变。本地已备份、health正常，逐行比较原始记录无变化。尚未部署阿里云。


2026-11-03 22:41：用户授权“检查组合，确认无问题后更新阿里云”。完成分步解锁、全50规则候选依赖检查、固定种子每目标抽样审查、实际小批落库及6项针对性检查，收紧生硬组合后6db12f9已部署。包含此前未部署的逐词输入、记忆/迁移分轴、165条静态变式和动态组合引擎。云端停服务后先备份 /var/lib/pels/before-composition-20261103-224143.zip（600）；旧运行代码和静态目录保留在 /opt/pels/.before-composition-20261103-224143（700）。离线初始化后、恢复服务前，answers/feedback_events/progress/memory_states相对快照逐行比较均0变更/丢失，SQLite完整性ok，新表存在。service active、health正常，HTTPS首页及新JS/CSS200、未登录profile401，原portfolio/index.html哈希不变。未向真实库提交模拟答题；未重跑全套或两个月模拟。

2026-11-05：8006b40已静态上线。中文提示并排显示、触摸答案和播放保留输入焦点。首页和新JS/CSS可访问、health正常、原作品集校验一致。回滚目录 /opt/pels/.before-meaning-touch-20261105-074037；未重启后端、未写学习数据库。移动尺寸隔离检查通过，iOS真机待用户复测。

2026-11-05：84cb491已上线，仅更新backend/app.py。6项隔离逐词检查通过（含自行纠正成功和提示仍不独立），未跑全套。部署前一致性备份 /var/lib/pels/before-input-correction-20261105-080816.zip；旧代码 /opt/pels/.app-before-input-correction-20261105-080816.py。health正常、input_corrections表存在、SQLite quick_check正常、未登录profile401。未重算历史成绩和FSRS，未向真实库提交模拟答案；未做历史所有行哈希比较。

2026-11-05：308032e已上线同题同词三次完整拼错专项规则。9项隔离后端检查和生产构建通过；服务health、新表、SQLite quick_check、HTTPS新资源与未登录401核对通过。备份 /var/lib/pels/before-word-practice-20261105-081606.zip，回滚 /opt/pels/.before-word-practice-20261105-081606。未向真实库提交模拟答题，未重放历史FSRS，未跑全套或iOS真机检查。

2026-11-05 23:37：4a3b148已部署阿里云，包含手机计划/三标签档案、长期薄弱项、唯一general-mainline新学路线及词典受信等价进度显示。备份 /var/lib/pels/before-plan-archive-20261105-233736.zip；回滚 /opt/pels/.before-plan-archive-20261105-233736。七类原始学习表与部署前快照逐行保持，SQLite正常，课程设置核对general-mainline；service active、health、JS/CSS、未登录401及原作品集哈希通过。未用本地数据库覆盖云端，未向线上提交模拟答题。16项相关检查+1项等价筛选检查和构建通过；非全套/非iOS真机验收。

2026-11-06 18:06：8b50cd5已实际部署，公共共享库SHA256为840bbe59005b56bcd5b0c23c2680983e48203481da514dc1e0f883bac54b2bdc。快照 /var/lib/pels/before-shared-performance-20261106-180645.zip，回滚 /opt/pels/.before-shared-performance-20261106-180645。七类原始学习表逐行保留、SQLite正常、service/health/新JS与CSS/未登录401/原作品集哈希通过。开启FSRS时间穿插，78092原始配对统一登记词典，新词均未学；新增内容不复制成绩。12项接入针对性检查及此前8项页面检查通过，非全套。

2026-11-06 18:25：课程与查询最终运行版本8eb5576。快照 /var/lib/pels/before-course-query-20261106-182559.zip，回滚 /opt/pels/.before-course-query-20261106-182559。2718路线目标、七类学习表保留、SQLite、health、静态资源、未登录401和作品集哈希核对通过。未用本地数据库覆盖线上；未向线上提交模拟答题。

2026-11-06 23:11：29cf493已部署页面缓存、轻量加载及浏览器逐词即时核对；快照/var/lib/pels/before-fast-pages-20261106-231131.zip，回滚/opt/pels/.before-fast-pages-20261106-231131。原始学习记录、2718路线目标、服务/HTTPS资源/认证隔离/原站哈希通过。性能只读复测与边界见36号说明，未向生产提交模拟答案。
## 2026-11-08 自定课程替换版已部署（738b65a）
用户要求将今日学习/学习计划切换至自定课程。部署前一致性快照：`/var/lib/pels/before-user-courses-738b65a.zip`；后端与静态页回滚副本：`/opt/pels/.before-user-courses-738b65a`。服务器工作区原有 `portfolio/index.html` 修改未覆盖。拉取738b65a并复制backend/scripts/deploy/dist后重启 `pels-english`；服务active，本机health 200。公网 `/eng/`、`/eng/api/health`、新JS/CSS均200；未登录 `/eng/api/profile` 返回401（预期鉴权行为）。最终使用 `admin@120.55.186.234` 和本机 `english_backup` SSH凭据；先前root账户尝试因账户不匹配被拒。未运行测试、未登录后导入课程或提交答题；验收范围仅部署、健康、静态资源与未登录鉴权，未做认证后浏览器学习流程和真实设备验证。

## 2026-11-09 今日学习界面修复（待部署）
用户指出自定课程不应改造今日学习界面。候选版本已将学习路由接回原 `Study` / `WordSpelling` 组件，保留释义先看、隔题后拼写、错题继续编辑/按住看答案、正确后由用户点击自评；仅新课程题目与独立复习API接入，并添加新课程历史展示。所有进度写入 `user_learning_*`，未调用旧answers/feedback_events/FSRS写入路径。

本地与发布源 TypeScript/Vite 生产构建通过（JS `index-BeJ6w84S.js`，CSS `index-CMMeBJf0.css`）；未运行测试。没有已登录业务流程或真机验收。阿里云尚未部署：本机OpenSSH明确拒绝读取既有 `C:\Users\X\.ssh\english_backup`，故未制作云端部署快照、未上传文件、未重启服务、未修改线上数据。待凭据可读后按标准流程备份、部署并验证。

## 2026-11-09 今日学习界面恢复（已部署）

定位结论：`738b65a` 把今日学习路由从 `Study` 换成 `UserCourseStudy`；随后只改回了源码、未重打产物——暂存里的 `frontend/dist/assets/index-CjGas0IR.js` 与 `738b65a` 的产物 blob 完全相同，所以线上仍是新版输入框界面（含“查看可接受答案”）。旧版实现为 `Study.tsx`（释义先看 → “看好了，开始练习”）＋`WordSpelling.tsx`（`.word-slots` 每词一个 `.word-slot`，CSS `border-bottom` 画横线，透明输入框逐字母输入）；服务器旧备份 `index-DsPh9x6s.js` 也是新版，不能作为对照。

处理：在发布目录用共享 `node_modules`（vite 6.4.5）重建前端，`--base=/eng/`，产物 `index-CjjfmpLo.js` / `index-CNiQdhll.css`；包内 `请回忆拼写`×1、`查看可接受答案`×0。只同步 `frontend/dist`，后端未改动（`main.tsx` 已全部走 `/user-courses/*`，`Study` 仅用 `q.item_id` 调 `/api/user-courses/item/{id}` 取释义，不写旧 `answers`/`progress`）。

备份：一致性快照 `/var/lib/pels/before-study-ui-rebuild-20261109-005910.zip`（600，CRC 无错、`quick_check=ok`，user_courses 1 / groups 30 / items 595 / states 595，answers 与 progress 均为 0）。回滚副本 `/opt/pels/.before-study-ui-rebuild-20261109-005910/backend` 与 `/var/www/pels-static/.before-study-ui-rebuild-20261109-005910/eng`。服务器工作区仍仅有 `portfolio/index.html` 未提交修改，sha256 前后一致。

验收：service active、NRestarts=0，本机 health 200；公网 `/eng/` 200、`/eng/api/health` 200、`/eng/api/profile` 401；新 JS/CSS 均 200；线上 bundle 含 Study 文案且无 UserCourseStudy 文案。未运行测试、未推送 Git、未登录走完整学习流程、未做真机验收，也未向真实库提交任何答题。

## 2026-11-09 释义字段修复（已部署）

定位（只读核对线上库 payload 后确认）：

1. `user_courses.normalize_course` 只把 `common_collocations` 整体改名为 `collocations`，条目内部仍是 `english`/`chinese`；而 `app.py::_user_course_question` 按 `en`/`zh` 取值，导致“常用搭配”只渲染出空的行。
2. 单词释义卡的 `structure` 与 `usage` 都回退成中文意思，`memory_association` 在本课程 205 个词里全为空，所以“核心用法”实际重复显示了一遍中文意思。
3. `word_root` 被映射成 `{part,value}` 后，渲染端却按 `form`/`value`/`meaning` 拼接，丢掉“词根/前缀/后缀/构词说明”标签与 `formation_note`。
4. `target.required_material`（本组目标讲解）既没进入题目 payload 也没渲染；同时把 `target.chinese`（知识点标题，如“主干先行……”）当成例句的中文翻译显示。
5. `KnowledgeContent.tsx` 里有一段与课程数据无关的硬编码“动词/主语/动作对象”语法说明。
6. 渲染端在只有 `initial`、`data` 为空时读 `data.explanation` 会抛空引用（句子/迁移题），句子题还会输出空的结构段落。

修改：`backend/app.py::_user_course_question` 的 word/focus/sentence 三个分支改为按课程 JSON 结构取值，并同时兼容已入库旧行（`english`/`chinese`）与新行（`en`/`zh`）；补充 `required_material`、`mnemonic`、`review_note`、词形含词性、词源带标签、UK 音标。前端 `KnowledgeContent.tsx` 增加 grammar 标签、UK 音标、重音文案、记忆联想/学习提示/讲解要点，删除硬编码语法段，空结构区不再渲染；`Study.tsx` 重音文案同步。课程文件仍是 `backend/resources/foundation_30_groups_course.json`（`format_version: 1`），导入仍走 `normalize_course`；`starter_course`/`mainline_course` 仅保留给测试模式与旧 `/api/next`。

构建：`index-CZTQlkdy.js`（212,597 B）、`index-CNiQdhll.css`（77,710 B）。sha256 与本地产物逐字节一致：JS `f33ebe9e7fa972e274fe5a4d038b55f6dba403d8b2448697339bc5779049aa8b`，CSS `fbe5251a0f2e80bc3da0e79ca16ba1668cedd42c3a1fbd14896a18cb07a4a3e4`，app.py `632bf5b4ad2c6742a1c782fcb6c1ad5b36fef058fe4d4cc364ac2f852fc285b8`。首轮部署后发现新加的局部取值函数与 SQLAlchemy 的 `text` 同名，会遮蔽后续 `text('SELECT …')`，已改名为 `clean` 并重新部署（最终线上为准）。

备份：一致性快照 `/var/lib/pels/before-meaning-fields-20261109-080422.zip`（`quick_check=ok`，user_courses 1 / user_course_items 595 / user_learning_state 595 / user_learning_events 3）；回滚副本 `/opt/pels/.before-meaning-fields-20261109-080422/app.py` 与 `/var/www/pels-static/.before-meaning-fields-20261109-080422/eng`。未改动服务器工作区的 `portfolio/index.html`，未用本地库覆盖线上库，未写入任何学习/测试数据。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；新 JS/CSS 均 200（字节数与本地构建一致），`index.html` 指向 `index-CZTQlkdy.js`，journal 无异常。未运行测试、未推送 Git、未登录做交互验收、未做真机验收。

## 2026-11-09 界面三处调整（已部署）

1. 自评按钮顺序：只有单词卡的三个状态改为「记住 / 熟悉 / 模糊」（快捷键仍是 1/3/2）；搭配、规则、语法、句子保持「模糊 / 记住 / 迁移」。
2. 词典页新增“课程内容”区块（`CourseContent.tsx`，位于导入区之前）：按组展示目标词/词块（英文、中文、词性）、本组目标与每词状态；点某个词按需请求 `/api/user-courses/item/{id}`，复用 `KnowledgeContent` 展示资料，未新增学习流程。
3. 进度展示：课程级进度条 +“已学 X / 595 项 · 单词/词块 X / 205”，每组“已学 x / y 词”，每词右侧状态徽标。后端 `GET /api/user-courses/{course_id}` 新增 `items`（id、组位置、题型、status、last_confidence）与 `progress` 汇总，`course` 原字段保留，导入页不受影响。数据用 LEFT JOIN + `COALESCE(status,'new')`，缺状态行不会漏词。
   口径（待用户确认）：已学 = 状态不是 `new`（点开过释义或自评过）；总进度按全部 595 条（单词+组目标+句子+迁移）计，单词/词块另给 205 的子进度；每词状态取最近一次自评，无自评但已看释义显示“未评”，从未打开显示“未学”。
4. 移动端导入框：`.user-course-panel` 在 `max-width:700px` 与 `(max-width:1000px) and (max-height:500px)` 下 `display:none`，不占位；桌面端样式不变。

构建：`index-CjZtBKO4.js`（216,803 B，sha256 `bf54d75f…a489b`）、`index-DnrGzJMU.css`（79,583 B，sha256 `4d45bdbe…18ec6`）、`app.py`（sha256 `c9e14cce…02f5`），三者与线上逐字节一致。

备份：`/var/lib/pels/before-course-dict-20261109-083004.zip`（`quick_check=ok`，user_courses 1 / items 595 / states 595 / events 4）；回滚副本 `/opt/pels/.before-course-dict-20261109-083004/app.py` 与 `/var/www/pels-static/.before-course-dict-20261109-083004/eng`。未改动服务器工作区 `portfolio/index.html`，未覆盖线上库，未写测试数据。

验收：service active、NRestarts=0，本机 health 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；新 JS/CSS 200 且与本地构建哈希一致，`index.html` 指向新 bundle；journal 无异常。未运行测试、未推送 Git。

## 2026-11-09 词典课程内容区全量展示（已部署）

只改前端两个文件，后端与接口未动。`GET /api/user-courses/{course_id}` 本来就返回全部 595 条（205 词 + 30 组目标 + 60 句 + 300 迁移）与 `progress`，此前的限制来自前端只筛 `item_type==='word'`。

1. `CourseContent.tsx`：按后端 `group_position, item_position` 原序渲染本组全部条目（单词/词块 → 本组重点 → 2 条必背句 → 10 条迁移案例），类型切换处插入「本组重点 / 必背句 / 迁移案例」小标题；句子与迁移案例为静态紧凑行（中文提示 `prompt` + 代表性英文 `answer`），不展开资料卡；单词与本组重点仍按需请求 `/api/user-courses/item/{id}` 复用 `KnowledgeContent`。
2. 状态：每项左侧 4 格 SVG 小饼图，空=未学、1/4=模糊、2/4=记住、3/4=熟悉、满=迁移；取值优先 `last_confidence`，缺失回退 `status`（`relearning` 计为模糊）。单词/词块只有前四档，组目标/必背句/迁移案例用「迁移」满格；「熟悉」青绿、「迁移」紫色，避免两档满格混淆。右侧保留状态文字。
3. 布局：`style.css` 以 `.course-item` / `.mini-pie` / `.course-type-label` 替换旧 `.course-word` / `.course-status`（旧类已无引用）；行内英文 14px、中文 11.5px、行高 1.22、中文最多 2 行截断，手机端再收一档；每组 `<details>` 可折叠，默认只展开第一组。
4. 课程级进度条与“已学 X / 595 项 · 单词/词块 X / 205”、每组“x / y 词已学”口径完全保留，本轮未改计数口径；`items` 顺序与 `user_courses.py::_items()` 一致，未新增梳理流程。

构建：`index-BI79jVbN.js`（217,466 B，sha256 `874f182e…3b9e`）、`index-TyoT2vl9.css`（80,080 B，sha256 `63f023de…6cef`），线上与本地逐字节一致；`app.py`、`user_courses.py` 未改（备份副本仅作回滚用）。

备份：一致性快照 `/var/lib/pels/before-coursecontent-20261109-085045.zip`（`quick_check=ok`，user_courses 1 / groups 30 / items 595 / states 595 / events 6，类型 word 205、focus 30、sentence 60、transfer 300）；回滚副本 `/opt/pels/.before-coursecontent-20261109-085045/{app.py,user_courses.py}` 与 `/var/www/pels-static/.before-coursecontent-20261109-085045/eng`。未覆盖线上库、未写测试数据、未推 Git。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；新 JS/CSS 均 200（217,466 / 80,080 字节），`index.html` 指向 `index-BI79jVbN.js` 与 `index-TyoT2vl9.css`；journal 无异常，线上已有真实请求命中 `/api/user-courses` 与详情 200。未运行测试、未做真机验收。

## 2026-11-09 词典课程行改严格单行（已部署）

只改前端两个文件，接口与后端未动。上一版英文与中文上下堆叠、中文最多两行，手机上一屏条数偏少。

1. `style.css`：`.course-item-text` 由 `display:grid` 改为横向 flex（`align-items:baseline`），英文 `flex:none; max-width:58%; white-space:nowrap; text-overflow:ellipsis`，中文 `flex:1 1 auto; min-width:0; white-space:nowrap; text-overflow:ellipsis`，两者固定 8px 间隔并用 `small::before` 的「·」作分隔符；行高 1.25、行内边距 4px 0、最小高度 30px（手机 28px / 3px）。删除已无用的 `-webkit-line-clamp` 与 `.course-item.static`。
2. `CourseContent.tsx`：所有条目（含必背句、迁移案例）统一为可点击行，默认单行省略；点击后在行下展开完整内容——单词/组重点仍是 `KnowledgeContent` 资料卡，句子/迁移案例展开完整英文与完整中文提示（`.course-item-full`）。每行加 `title` 便于悬停查看截断文本。
3. 折叠分组、4 格饼图与配色、状态文字、课程级进度条、每组“x / y 词已学”均保持原样，未改计数口径。

构建：`index-BgYYyNwO.js`（217,679 B，sha256 `770ae044…2bed`）、`index-CehuUvHD.css`（80,396 B，sha256 `a264adc8…2506`），线上与本地逐字节一致；产物 CSS 含单行 flex 规则且 `-webkit-line-clamp` 计数为 0。

备份：一致性快照 `/var/lib/pels/before-courseline-20261109-085900.zip`（`quick_check=ok`，user_courses 1 / groups 30 / items 595 / states 595 / events 8）；回滚副本 `/opt/pels/.before-courseline-20261109-085900/{app.py,user_courses.py}` 与 `/var/www/pels-static/.before-courseline-20261109-085900/eng`。未覆盖线上库、未写测试数据、未推 Git。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；新 JS/CSS 均 200（217,679 / 80,396 字节），`index.html` 指向新 bundle；journal 无异常。未运行测试、未做真机验收，行内省略效果未在真机浏览器确认。

## 2026-11-09 释义卡核对与默认自评移除（已部署）

只改前端（`main.tsx`、`Study.tsx`、`style.css`），后端与接口未动。`yesterday` 逐项核对（课程 JSON 与线上库 payload 一致）：词义/词性/音节/重音/例句/搭配全部正确；`word_forms` 为空数组、`word_root` 五个字段为空串，所以“词形、词源”不显示是数据为空而非漏渲染；`required_material` 只写进 `focus` 条目 payload（`app.py:840-841`），单词卡不显示属设计如此。

1. 音标：数据里 UK `/ˈjestədeɪ/`、US `/ˈjestərdeɪ/` 两套都在，问题在学习态标题栏只取 `ipa_us` 且无标注，资料卡又在 `study` 模式下隐藏带 US/UK 的 meta 行。`Study.tsx` 标题栏改为 `US … · UK …` 并列（两者相同时只显示一个）。
2. 记忆历史：`/api/user-courses/history/{item_id}` 读的是 `user_learning_events` 与 `user_learning_state`，属本批用户课程自己的表；`D1`=首次练习日起第 1 个自然日，`间隔第0阶`=`user_learning_state.interval_index` 初值，`fuzzy`=该次自评事件。不是旧 progress/FSRS 数据串入，未做任何数据迁移；“间隔第N阶”仅为沿用旧文案。
3. 默认勾选：`main.tsx` 的 `confidence` 初始值与 `applyQuestion` 重置值原本都是 `'remember'`，导致按钮带勾且回看时恢复上次选择（`selectedFeedback={confidence}`）。两处改为空串后，初始与每题重置均无选中，回看也不恢复。提交路径本来只由按钮 `p.submit(v)` 或数字快捷键显式传值，`Enter` 仅发音，不存在未选择就写入的分支。
4. 居中：初次学习态「看好了，开始练习」容器加 `memo-ratings-single`，`style.css` 用 `display:flex;justify-content:center` 与按钮 `width:auto;min-width:min(240px,100%)` 实现左右对称留白，桌面与手机一致；三按钮自评区不受影响。

构建：`index-BkAW1cHJ.js`（217,818 B，sha256 `a7d472aa…5966`）、`index-Cdr77Jo8.css`（80,532 B，sha256 `ffb397cd…2877`），线上与本地逐字节一致；产物含 `memo-ratings-single` 与 `US ` 标签，确认是新构建。

备份：一致性快照 `/var/lib/pels/before-cardfix-20261109-091959.zip`（`quick_check=ok`，user_courses 1 / items 595 / states 595 / events 8）；回滚副本 `/opt/pels/.before-cardfix-20261109-091959/{app.py,user_courses.py}` 与 `/var/www/pels-static/.before-cardfix-20261109-091959/eng`。未覆盖线上库、未写测试数据、未推 Git，`portfolio/index.html` 未触碰。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；新 JS/CSS 均 200（217,818 / 80,532 字节），`index.html` 指向新 bundle；journal 无异常。未运行测试、未做真机验收，居中与双音标显示效果未在真机浏览器确认。

## 2026-11-09 词典课程区四类可见与行右对齐（已部署）

“每组只显示 8 个单词”核对结论：接口与数据无问题，是设备上仍在运行的旧 bundle 所致。线上库 `user_course_items` 四类齐全（word 205 / focus 30 / sentence 60 / transfer 300），第 1 组即 8 词 + 1 重点 + 2 句 + 10 迁移共 21 条；`/opt/pels/backend/app.py` 的 `get_user_course` 也是 `SELECT … ORDER BY group_position,item_position` 返回全部行。而部署备份里上一版 `index-CjZtBKO4.js` 的课程块只 `map` 了 `Y.vocabulary`，正好渲染 8 条词、不含其余三类——与用户看到的现象完全吻合；词典页在旧版页面里保持打开时不会自动换 bundle，刷新后才会加载新产物。本轮新构建再次更换 hash，`index.html` 也是 no-cache，正常刷新即可拿到新逻辑。

1. `CourseContent.tsx`：行内去掉右侧状态文字（`.course-item-state` 已从 DOM 与 CSS 删除），只保留左侧 4 格饼图 + `aria-label`/`title` 提供等级文字；英文在饼图右侧，中文用 `margin-left:auto` 推到行尾并右对齐，两者都 `nowrap + ellipsis`，行高保持 1.25、上下内边距 4px。
2. 组顺序：按 `group_type`（缺省回退 `target.type`）排序 规则 → 语法 → 搭配，未知类型排在最后并按原序号稳定排序；默认展开的是排序后的第一组。
3. 组内顺序：按 `item_type` 排序 本组重点 → 单词/词块 → 必背句 → 迁移案例，同类内保持 `item_position` 原序；每组“x / y 词已学”、课程级进度条、折叠行为、饼图配色均未改。
4. 提示文案同步为“组按 规则 → 语法 → 搭配 排列，每组先出本组重点…”。

构建：`index-Bukemvd0.js`（218,205 B，sha256 `33d87455…fc73`）、`index-BRPckT0c.css`（80,478 B，sha256 `7ee158e5…570d`），线上与本地逐字节一致；产物 CSS 中 `course-item-state` 计数为 0、`text-align:right` 与 `max-width:62%` 存在，确认为新构建。

备份：一致性快照 `/var/lib/pels/before-dictorder-20261109-092430.zip`（`quick_check=ok`，1 课程 / 595 项 / 595 状态 / 8 事件）；回滚副本 `/opt/pels/.before-dictorder-20261109-092430/{app.py,user_courses.py}` 与 `/var/www/pels-static/.before-dictorder-20261109-092430/eng`。未覆盖线上库、未写测试数据、未推 Git，`portfolio/index.html` 未触碰。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；新 JS/CSS 均 200（218,205 / 80,478 字节），`index.html` 指向新 bundle；journal 无异常且已有真实请求。未运行测试、未做真机验收。

## 2026-11-09 学习进度接续与快捷键映射（已部署）

一、“每次打开都从 `meet` 开始”的根因

身份：线上 `PELS_AUTH_ENABLED=1`，`private_auth.PrivateAuth.guard` 在中间件统一拦截 `/api/*`；唯一凭证是登录下发的 `pels_session`（HttpOnly、Secure、SameSite=Lax、`path=/eng/`、14 天），会话存在 `/var/lib/pels/auth.db`；学习数据只有 `/var/lib/pels/learning.db` 一份。前端没有 localStorage/sessionStorage 学习标识，也没有匿名访客 ID，不存在“每台设备各生成一个 ID”。手机与电脑用同一密码登录即同一身份、同一进度；未登录时所有学习接口 401（界面停在 AuthGate），所以跨设备同步的前置条件就是登录同一账号，登录后刷新天然接续。

根因在 `user_courses.next_item` 的候选条件与排序：线上库 `meet` 当天被评 fuzzy 三次（`seen_count=3`、`fuzzy_today=3`、`due_day=当天`、`repeat_after_no=12 ≤ event_no=12`），旧 SQL 将其归入“当天重练”档；而当天 introduce 后尚未自评的 `together`（`status=learning`、`seen_count=0`）只落在最后的 ELSE 档。同档按 `group_position`/`item_position` 排序，位置最靠前的 `meet` 每次都被选中；事件表中 `meet/fuzzy` 出现 3 次也印证了这个闭环。同一缺陷还会让 introduce 之后取下一题时跳回第 1 组。

修复：排序改为 0 当天引入未自评（继续当前这条）→ 1 往日到期复习 → 2 当天重练（重复阈值已到，且 `fuzzy_today<=1`，避免同一个词整天霸占队列）→ 3 新内容 → 4 其余；候选条件与排序逐档对应。未改动任何旧记录。真实库快照（含 WAL）模拟：打开返回 `together`，随后 `together → because → early → together → coffee → early`，`meet` 不再回来；部署后用线上模块在快照上复算，仍返回 `together`（`learning, seen_count=0`）。

二、快捷键改为 Ctrl=看答案、Enter=发音、1=记住、2=熟悉、3=模糊

`main.tsx` 的 values 映射改为 `keys.clear→remember`、`keys.hard→熟悉/迁移`、`keys.forgot→fuzzy`；`Study.tsx` 自评按钮的 kbd 改为读取 `keys.clear/hard/forgot`（此前“熟悉”误显示 `keys.familiar=4`），无自定义时回退 1/2/3；非单词条目为 记住 1 / 迁移 2 / 模糊 3。`keybindings.tsx` 默认值不变（1/2/3、Control、Enter），只把设置页三项文案改为“记住（自评）/ 熟悉 / 迁移（自评）/ 模糊（自评）”。线上 `app_settings` 只有 `courses-cleared-v1` 与 `interface-theme`，没有已保存的 keybindings，因此不需要迁移。Ctrl 单独按下才触发看答案，Ctrl+C 等组合键不拦截；Enter 在拼写输入框内照常触发发音。

构建：`index-C76KGW5b.js`（218,378 B，sha256 `ce2368b0…42dd0`）、`index-BRPckT0c.css`（80,478 B，sha256 `7ee158e5…570d`，未变化）；bundle 中确认 `["familiar","熟悉",keys.hard||"2"]` 与 `["fuzzy","模糊",keys.forgot||"3"]`。后端 `user_courses.py` sha256 `43b6583a…91fa4`。

备份：一致性快照 `/var/lib/pels/before-progresskeys-20261109-093615.zip`（`quick_check=ok`，1 课程 / 595 项 / 595 状态 / 8 事件）；回滚副本 `/opt/pels/.before-progresskeys-20261109-093615/{app.py,user_courses.py}` 与 `/var/www/pels-static/.before-progresskeys-20261109-093615/eng`。未覆盖线上库、未写测试数据、未推 Git，`portfolio/index.html` 未触碰。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；新 JS 218,378 B、CSS 80,478 B 均 200，`index.html` 指向新 bundle；journal 无异常并出现真实用户 `/api/settings` 请求。未运行测试、未做真机键盘验收。

## 2026-11-09 快捷键真机无反应修复（已部署）

一、根因（生产 bundle 取证，不是推测）

`main.tsx` 的快捷键 `useEffect` 在挂监听之前写了 `if(page==='今日学习')return;`，而监听函数内部第一行又要求 `page==='今日学习'` 才继续。学习页上外层条件成立、直接 return，`window` 的 keydown/keyup 监听**从未挂上**；其他页面上外层放行，内层又把所有键吞掉——所以三个阶段的快捷键全部无效，与用户“完全没反应”的现象一致。

线上旧产物可逐字对出这段：`x.useEffect(()=>{if(G==="今日学习")return;function V(ue){if(G!=="今日学习"||ue.isComposing)return;…`（`index-C76KGW5b.js` / `index-Bukemvd0.js` / `index-DfSZT8E.js`）。新产物同一位置已变为 `x.useEffect(()=>{function H(de){if(Z!=="今日学习"||de.isComposing)return;…`，`今日学习` 字面量计数由 17 降为 16，正好少掉这一处外层比较。

同轮修掉的三个次生问题：keyup 中残留 `page==='????'` 的损坏分支（旧产物 `????` 计数 1，新产物 0）；`(e.target as HTMLElement).closest('select')` 在 target 为 `Window`/`Document` 时会抛错，已加 `e.target instanceof Element` 守卫；设置项 `keys.familiar='4'` 的挑战升级分支只对旧题生效，已加 `!q?.item_id` 守卫，避免课程题误触 `/challenge`。监听仍挂在 `window` 的捕获阶段，三阶段共用同一个监听，不存在切到拼写/自评后失效的问题；`app_settings` 只有 `courses-cleared-v1` 与 `interface-theme`，没有旧 keybindings 覆盖；没有全局 `isContentEditable`/`input` 吞键，只对 `select` 放行。

二、每个键在三阶段的实际行为

释义卡（`kind=learn`）：Ctrl 按住显示答案、松开隐藏并记录一次提示；Enter 播放当前词发音；1/2/3 与「看好了，开始练习」等价，只写入 `introduce`，不传自评值。

拼写（`kind=recall`，未判定）：1/2/3 不拦截，按字符进入输入框；Ctrl 按住显示答案（`writing` 为真）、松开隐藏；Enter 只 `preventDefault` 并发音，输入框为单行 `input` 且无表单提交，不会误提交。

自评（判定正确后）：1/2/3 提交对应状态并走 `/user-courses/answer` 真正落库；Enter 仍只发音；Ctrl 因 `writing` 为假不再显示答案。

三、口径

单词/词块：记住 1 / 熟悉 2 / 模糊 3；句子、迁移案例、规则、语法、搭配：记住 1 / 迁移 2 / 模糊 3，`Study.tsx` 按钮 kbd 读 `keys.clear/hard/forgot`，与按键一致；无自定义时回退 1/2/3。后端 `submit` 对非单词只接受 `fuzzy/remember/transfer`，不接受 `familiar`——若要让非单词也多出一个独立“熟悉”槽位（第四个按钮 + 第四个键），需同时改接口与文案，本轮未擅自改动。

构建：`index-RJH_XGdJ.js`（218,234 B，sha256 `2b1603f6…d7d1`）、`index-BRPckT0c.css`（80,478 B，未变化）；产物中 `"familiar":"transfer"` 映射存在、`addEventListener("keydown"` 前无页面早退。

备份：一致性快照 `/var/lib/pels/before-keyfix-20261109-095524.zip`；回滚副本 `/var/www/pels-static/.before-keyfix-20261109-095524/eng`。未覆盖线上库、未写测试数据、未推 Git，`portfolio/index.html` 未触碰。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；`index.html` 指向 `index-RJH_XGdJ.js`，线上文件 sha256 `2b1603f6…d7d1`、218,234 B。未运行测试、未做真机键盘验收。

## 2026-11-09 自评按钮快捷键标注下移（已部署）

口径定案，未改后端：单词/词块三档 1 记住 / 2 熟悉 / 3 模糊；句子、迁移案例、规则、语法、搭配三档 1 记住 / 2 迁移 / 3 模糊；“非单词加第四个熟悉”作废。本轮只改显示。

`Study.tsx` 自评按钮与释义卡按钮的文字包进 `span.rating-label`，快捷键提示改为 `kbd.rating-key`，按钮由横排改为纵向两行（文字在上、按键在下）。`style.css`：`.memo-ratings button` 改 `flex-direction:column;gap:3px`，新增 `.rating-label` 与 `kbd.rating-key`（10px、`margin:0`、1px 内边距、无左侧外边距）；手机端原先的 `.memo-ratings kbd{display:none}` 删除（只保留拼写区 `kbd` 隐藏），底部自评条高度 44px → 52px，手机按键字 9px，避免两行挤在一起。释义卡与自评阶段共用同一套标注。

构建：`index-HIGADoXp.js`（218,380 B，sha256 `f0f1a9b9…4274`）、`index-Ds76w6XO.css`（80,781 B，sha256 `a48d232e…8d92`），线上与本地逐字节一致；产物中 `rating-label`、`rating-key` 各 2 处，`\.memo-ratings kbd{display:none\}` 计数 0。

备份：一致性快照 `/var/lib/pels/before-keylabel-20261109-1008.zip`（`quick_check=ok`，595 项 / 595 状态 / 9 事件）；回滚副本 `/var/www/pels-static/.before-keylabel-20261109-1008/eng`。未覆盖线上库、未写测试数据、未推 Git，`portfolio/index.html` 未触碰。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；新 JS/CSS 均 200（218,380 / 80,781 字节），`index.html` 指向新 bundle；journal 无异常且已有真实用户请求。未运行测试、未做真机布局验收。

## 2026-11-09 快捷键标注「看不到」核查与版本标识（已部署）

一、公网取证

`curl https://kannao.top/eng/` 返回的 `index.html` 引用 `index-Cf3YHRHm.js` 与 `index-DtIq9x8W.css`；两者均 200，JS 218,590 B、CSS 80,902 B，线上 sha256 与本地构建逐字节一致。JS 中 `rating-key` 命中 2 处、`build-version` 1 处；CSS 中 `kbd.rating-key` 命中 2 处，旧的 `.memo-ratings kbd{display:none}` 命中 0。响应头：`index.html` 为 `Cache-Control: no-cache` + `ETag` + `Last-Modified`（nginx 按 mtime/size），`/eng/assets/*` 为 `max-age=2592000` 但文件名带内容哈希；无 CDN 头、无 Service Worker（全站 `grep serviceWorker` 为空）、无第二份被 nginx 映射的副本（`/var/www/brand-portfolio/eng-app/**` 是源码目录下的旧 dist，`/eng/` 只映射 `/var/www/pels-static/eng`）。

访问日志（同一出口 IP，含我的 curl 与用户手机）：10:15:31 起有设备加载 `index-HIGADoXp.js`；10:25–10:26 多次 `GET /eng/`（含 304）与同构建资源；10:28、10:29 又分别加载了后续两次构建。也就是说 10:08 之后设备拿到的已是带两行标注的包，**没有出现“线上发旧文件”的证据**；剩余解释只有两种：设备在 10:08 前测的是旧包（旧包手机端 CSS 直接把 `kbd` 隐藏），或新包已生效但手机上 9px / 透明度 .65 的提示太小看不清。

二、渲染点与样式审计

自评按钮只在一处渲染：`Study.tsx`（释义卡的 `memo-ratings-single` 与判定后的 `memo-ratings` 共用同一套）。`UserCourseStudy.tsx` 虽含自评按钮，但没有任何模块 import，属未挂载的死代码，不构成漏改。`Dictionary`、`UserCoursePlan`、`UserCourseProfile` 无自评按钮。

移动端规则逐条核对：`kbd` 相关只剩 `.memo-spelling-actions kbd{display:none}`（拼写区按钮提示，本轮范围外）；无 `font-size:0`、无针对 `.memo-ratings` 的 `overflow:hidden` 裁切；底部条 52px，容纳 17px 文字 + 2px 间距 + 13px 提示共 32px。用本地静态页 + 线上同版 CSS 实际渲染并截图，四个按钮的按键提示都在文字正下方、无裁切。

三、本轮改动

1. `settings.tsx`：设置页底部新增「页面版本 <bundle 文件名>」，直接从 `script[type=module][src*="/assets/index-"]` 读取，用于判断设备实际跑的是哪一版；看不到这行即为旧包。
2. `style.css`：提示字号 10px→11px、透明度 .65→.75；手机端单独提到 11px / 行高 13px / 透明度 1，避免“有但看不清”。

四、构建与验收

构建 `index-Cf3YHRHm.js`（218,590 B，sha256 `c5e655c3…741c`）、`index-DtIq9x8W.css`（80,902 B，sha256 `e0519623…d6f3`）。备份：数据快照 `/var/lib/pels/before-keyversion-20261109-1046.zip`、`/var/lib/pels/before-keycontrast-20261109-1052.zip`，静态回滚副本 `/var/www/pels-static/.before-keyversion-20261109-1046/eng`、`/var/www/pels-static/.before-keycontrast-20261109-1052/eng`。已重启，service active、NRestarts=0，公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401，`index.html` 指向新 bundle。未运行测试、未做真机键盘/视觉验收。

## 2026-11-09 返回上一个 / 词典改状态 / 提示样式 / 主题一致性（已部署）

一、状态覆盖（`backend/user_courses.py`、`backend/app.py`）

- `submit` 重构：状态推进抽成纯函数 `_next_state(prev,confidence,d,event_no,item_id)` 与 `_write_state`，自评时把「本次事件之前的状态」快照写进 `user_learning_events.pre_state`（`install()` 启动时 `ALTER TABLE` 补列，线上已确认为 `True`）。
- 新增 `overwrite(c,item_id,confidence,stamp)`：取该条最近一条事件（`ORDER BY created_at DESC,rowid DESC`），优先用 `pre_state` 还原到事件前状态（历史事件无快照时按“减一次”回退），再用新 confidence 重算并写回 `user_learning_state`，同时就地更新该事件的 `confidence`/`pre_state`。**不递增 `event_no`、不新增事件行**，因此 `seen_count` 净 +1、当天练习次数不变、前进不会重复引入；间隔按新 confidence 重算（`due_day`/`interval_index`/`repeat_after_no`），已发到前端的下一题不回滚，下一次取题按新状态重新排队。
- 路由 `POST /api/user-courses/overwrite`（`app.py`，注册在 `/{course_id}` 之前），成功后 `response_cache.bump('dictionary','plan','dashboard')`。只改 `user_learning_*`，未触碰 `answers`/`progress`/FSRS。

二、前端

- `main.tsx`：只把真正写入事件的那次自评压入 `previousItems`；`previous()`/`resumeCurrent()` 替代原未接线的回看脚手架；回看时以 `{...item,kind:'learn'}` 派生展示题，`checked/hint/result` 置空；回看中再次选择走 overwrite 并原地更新列表；数字键的 `familiar/transfer` 映射改用被回看条目的 `course_kind`。
- `Study.tsx`：工具栏新增「‹ 返回上一个」（无上一条时不渲染、回看首条时禁用），回看时显示「回到当前」+「回看模式」；回看卡片底部渲染三档自评。
- `CourseContent.tsx`：组内 `ITEM_ORDER` 改为 word → focus → sentence → transfer（本组重点不再置顶，并入第二类）；已有自评的条目右侧加 11.5px 无边框「改」，展开后显示 `StateEditor`，保存调 overwrite 并本地更新 `status/last_confidence`，饼图即时重绘。
- 提示样式：`kbd.rating-key` 去边框/内边距/背景，11px 小字，桌面 0.62、手机 0.78 透明度。
- 句子标题单行自适应：`Study.tsx` 新增 `FittedHeading`，`useLayoutEffect` 里先按 CSS 原字号测量，放不下就二分缩小到刚好一行（最小 13px），仍放不下才省略号；窗口 resize / orientationchange / 挂载后 150ms 重算，中英文同一逻辑。
- 主题：`.mobile-pages` 由硬编码 `#202223` 改为 `--nav-bg/--nav-fg/--nav-active/--nav-active-bg/--nav-border`，`--chrome-bg/--muted/--border` 两套变量补齐；`AuthGate` 在认证通过后先取 `/api/settings` 并 `PELSTheme.apply`，再渲染应用，消除“先按缓存主题绘制再跳变”。

三、构建与验收

最终构建 `index-BkJVHXjN.js`（222.56 kB，sha256 `9dcb1fd6…080a`）、`index-CI6SSKMz.css`（83.67 kB，sha256 `c46fa58f…81a7`），线上与本地逐字节一致；产物含 `kbd.rating-key`、`--nav-bg`、`item-state-editor`、`review-back`、`/user-courses/overwrite`。

备份：`/opt/pels/backups/round-20261109-104510` 与 `/opt/pels/backups/round-20261109-104624`（`eng` 静态回滚副本 + `app.py`/`user_courses.py` + `learning.db` 一致性快照）。未覆盖线上库、未写测试数据、未推 Git，`portfolio/index.html` 未触碰。

验收：service active、NRestarts=0，本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；`index.html` 指向新 bundle，JS/CSS 均 200 且 sha256 与本地一致；`user_learning_events` 已含 `pre_state` 列（14 事件 / 595 状态未变）；journal 无异常，已有真实用户请求。未运行测试、未做真机交互验收。

## 2026-11-09 课程 v2 干净重来 / 拼写与发音修复 / 主题首屏（已部署）

一、课程库

- 备份 `/opt/pels/backups/round-20261109-105634`：`eng` 静态副本、`app.py`/`user_courses.py`、`learning.db`（sqlite backup API 快照）、`auth.db`。
- 停服后清空 `user_course_*` / `user_learning_*`，`event_no` 归零；未触碰 `answers`/`progress`/`feedback_events`/FSRS。
- 导入 `backend/resources/foundation_30_groups_course_v2.json`：1 门课、30 组、690 项（word 300 / focus 30 / sentence 60 / transfer 300）；`user_learning_state` 689 `new` + 1 `learning`（用户已试学第一条），`quick_check=ok`；`/api/user-courses/next` 首题为第 1 组 `meet`。

二、拼写判定

- 根因：拼写槽草稿不含句末标点，`/user-courses/check` 与 `submit()` 只做 casefold，v2 带句号的 360 条句子/迁移永远不相等，且前端错误分支静默。
- 新增 `user_courses.normalize_answer()`（NFKC、撇号统一、去尾标点、折叠空白、casefold），用于 `submit()`、`/user-courses/check`、`/check-word` 课程分支；`Study.tsx` 增加 `correct:false` 可见提示。

三、发音

- `/api/pronunciation/device-us` 的白名单增加 `user_course_items.answer` 与 `accepted_answers`（原来只查 `knowledge`，线上 0 行，iOS 课程句子全 400）。
- `speech.tsx` 改为 oxford → device-us → 本机 speechSynthesis 降级链，失败文案明确且不阻塞答题。实测：句子 `device-us` 200 `audio/wav`，单词 `oxford-us` 200 `audio/mpeg`。

四、主题首屏

- 新增公开 `GET /api/theme-init.js`（`private_auth.py` 放行），`index.html` 在 `<head>` 同步加载并写入 `data-theme`；`app_settings.interface-theme = "light"` 时首帧即浅色，不再先深后浅。
- `settings.tsx` 移除 `prefers-color-scheme` 的 change 监听，一次加载内主题固定；浏览器检查工具切换媒体查询不再重绘整页。
- 无痕实测（系统 dark=true）：首帧 `data-theme=light`、`body` 背景 `rgb(243,245,245)`；点击密码框后两者不变。

五、其它修复

- `Study.tsx` 返回按钮改为始终渲染，空栈 `disabled`（原来栈空直接不渲染且 `previous()` 静默返回）。
- `CourseContent.tsx` 词典组内小标题「本组重点」→「搭配」。
- `/api/knowledge/{id}` 查询课程项时缺 `status` 列导致 500，改为 `LEFT JOIN user_learning_state`（`app.py:438`）。

六、构建与验收

- `index-xqdAmS08.js` 223.17 kB，sha256 `a4efbd0f…c135`；`index-CI6SSKMz.css` 83.67 kB，sha256 `c46fa58f…81a7`；线上与本地一致。
- service active；本机 `/api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401；`/eng/api/theme-init.js` 200 且返回 `server="light"`；journal 无新异常。未运行测试、未推 Git、`portfolio/index.html` 未触碰。

## 2026-11-09 回看游标 / 工具栏图标化 / 词典「改」收进展开区 / 标签页记忆（已部署）

只改前端（`main.tsx`、`Study.tsx`、`CourseContent.tsx`、`style.css`），后端与接口未动。

一、回看改为「时间线 + 游标」

- `main.tsx:75` `previous()`：`previousItems` 是时间线数组（只装真正写入事件的条目），`reviewIndex` 是游标，`null` 表示最新（当前题）。回退只移动索引，不重新请求、不插入新题、不重复计数。
- `main.tsx:83-91` `submitAnswer()` 回看分支：游标不在最新时只调 `/api/user-courses/overwrite`，就地更新该条 `status/last_confidence`，然后游标 +1；游标本来在最后一条则前进到 `null`（回到当前题）。只有 `reviewIndex===null` 才走 `/user-courses/answer`、取下一题并把刚答的题压入时间线。`overwrite` 不新增事件、不递增 `event_no`。
- `main.tsx:137`：`Esc` 绑定 `previous()`，与按钮同义；最旧一条时按钮禁用且 Esc 无操作，最新一条不越界。
- `main.tsx:195-196`：`reviewTotal = previousItems.length + (当前题存在 ? 1 : 0)`，`reviewPosition = reviewIndex + 1`；`Study.tsx:82` 回看态显示「回看 2/3」。
- 快捷键未变：回看卡是 `kind:'learn'` 全展开，Enter 仍只发音；Ctrl 看答案要求 `writing`，回看态为 false，不会误触发或改状态。

二、工具栏图标化

- `Study.tsx:82` 正常态只留 `‹`，回看态「回到当前」只留 `»`，语义保留在 `aria-label`/`title`；`style.css` 点击区 36px，手机 44px。

三、词典「改」入口

- `CourseContent.tsx:115`：按钮从行内移到 `course-item-detail` 内、释义之后，仅在展开且已有自评时渲染；折叠态 DOM 中不存在，折叠行高与单行排版不受影响。`style.css` 的 `.course-item-edit` 改为块级底部按钮，提示文案同步（`CourseContent.tsx:130`）。

四、标签页位置记忆

- `main.tsx:20-26`：页面与 `#/study|plan|dictionary|profile|settings`（另含 `lesson`）双向映射；初始化优先 hash，其次 `localStorage['pels-page']`，都没有才「今日学习」。
- `main.tsx:55-65`：首次同步用 `replaceState`，之后切页 `pushState`，并监听 `popstate`/`hashchange` 回写页面状态。刷新、下拉刷新、浏览器前进后退都停在原页；回看/学习流程状态不写入地址。

五、构建与验收

- `index-8uhkZIkd.js`（224,661 B，sha256 `41923cc3…9d28`）、`index-DhUp5P8M.css`（83,875 B），线上与本地逐字节一致；产物含 `pels-page`、`回看 `，`返回上一个</em>` 计数 0。
- service active；公网 `/eng/`、`/eng/api/health`、`/eng/assets/index-8uhkZIkd.js`、CSS 均 200；journal 无异常。未运行测试、未登录做真机交互验收、未推 Git，`portfolio/index.html` 未触碰。

## 2026-11-09 回看显示「没出现过的词」：取值来源修复（已部署）

一、原来是哪里取的

- 改动前的回看卡不是从「刚答完那道题的快照」取内容：`current`（卡片条目）、`expected`（校验答案）、`limit`（拼写格数）都走 `dashboard.items.find(i => i.id === q.id)`，也就是**课程列表**；`previousItems` 还是 `/dashboard` 的 `history` 反转后按 `knowledge_id` 回课程列表拼出来的条目（只存 id 再反查）。
- 课程列表是整门课、与本次答题顺序无关；历史拼接又可能只拿到 `knowledge_id` 而没有词/句/中文，所以回看时补出来的可能是课程里存在、但这次根本没学过的词，或和刚答的对不上。

二、改成哪里取的

- `main.tsx:97`：只在真正提交自评时压栈，压的是 `{...q}` **完整题目对象快照**（`id`、`item_id`、`answer`、`prompt`、`kind`、`knowledge` 全在快照里），不再只存 id。
- `main.tsx:192`：回看卡只读 `previousItems[cursor]`，`q` 与 `current` 同源于该快照；回看不再回查课程列表，也不再重新请求题目。
- `main.tsx:191-196`：新增 `reviewCursor`（把 `reviewIndex` 夹到 `[0, len-1]`），渲染条目、「回看 x/y」、`overwrite` 目标三处共用同一下标；`previous()` 与回看态 `overwrite` 分支同样按夹紧后的下标计算，首次进入取 `len-1`，末条不越界。
- `main.tsx` 给 `<Study>` 加 `key`（回看每一步 `review-<cursor>`，当前题 `live`），每个回看条目强制重挂载，`metadata`/输入/朗读状态不会从上一条串过来。
- 课程导入（`dictionary-imported`）时清空时间线与游标，旧课程条目不会残留在回看里。

三、验证（无登录密码：构建产物 + 无头浏览器 + 模拟接口）

- 用 headless Chrome 加载 `frontend/dist` 真实产物，模拟队列「新学 → 回忆」返回三条：item-a/甲/aaa、item-b/乙/bbb、item-c/丙/ccc。脚本连续走完 a、b，停在 c 的回忆卡（英文词尚未出现），连点 `‹` 两次：
  - 第 1 次：标题 `bbb`、中文 `n.乙`、`回看 2/3`；
  - 第 2 次：标题 `aaa`、中文 `n.甲`、`回看 1/3`。
- 同一次运行的接口轨迹：`answer item-a` → `answer item-b`；回看期间只有 `history/item-b`、`history/item-a`，**没有任何 `/user-courses/next`**。回看取到的 `item_id` 与最近两条答案事件顺序一致，没有被重新取题打乱。
- 构建 `index-ZvEqUg3X.js`（224,858 B，sha256 `611fee59…0710`）、`index-DhUp5P8M.css`（83,875 B）；线上与本地逐字节一致，旧产物已删除。
- service active；公网 `/eng/`、`/eng/api/health`、JS、CSS 均 200；journal 无异常。未运行仓库测试、未登录做真机点击验收、未推 Git，`portfolio/index.html` 未触碰。

## 2026-11-09 词典状态文字化、释义行对齐与记忆历史中文化（已部署）

一、词典状态

- `CourseContent.tsx` 的 `levelOf` 改为四级：未学 / 模糊 / 认识 / 熟悉（单词、词块）/ 迁移（句子、迁移案例、规则、语法、搭配）；熟悉与迁移同为最高档。
- 删除 `MiniPie`/`QUADS`，每行最左改为 `.course-item-state` 文字：`flex:none;width:25px;font-size:11px;white-space:nowrap`，灰/黄/蓝/绿四级；手机 24px/10.5px，行高不变。
- 自评第二档文案「记住」→「认识」，后端 `remember` 值不变。映射：`new`→未学；`fuzzy`/`relearning`→模糊；`remember`→认识；`familiar`→熟悉；`transfer`→迁移；`learning` 且无自评事件→「已看过、未自评」。
- `.item-state-editor` 三档顺序改为 模糊 → 认识 → 熟悉（单词）/ 迁移（其余），默认选中仍按实际状态；`当前状态` 留在左端，按钮组与「保存」整体靠右。`.course-item-edit` 改为带边框按钮，最小高度桌面 32px、移动端 40px，左右内边距 14/18px。

二、释义卡

- `MeaningLines` 的 `.meaning-line` 改为 `flex-wrap:nowrap`；`.meaning-pos` 最小宽 56px、基线对齐、不换行；新增 `.meaning-text{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}`，多行换行左缘与首行文字对齐，不再回绕到标签下。
- 学习卡音标行只保留 `US /.../`，UK 数据保留、词典详情仍显示；音节与重音照旧。
- 「看好了，开始练习」取消数字 1/2/3，改为空格（仅在释义卡且非回看态时 `preventDefault` 并前进；输入框内、回看态不拦截），按钮提示由 `1` 改为「空格」；拼写与自评的 1/2/3 不变。

三、记忆历史

- `RecentHistory.tsx`：内部枚举不再直出；课程条目显示中文四级状态，`learning` 且无自评事件显示「已看过、未自评」，`new` 显示「未学」。
- 「间隔第 N 阶」改为「尚未进入复习」/「下次复习：N 天后」/「下次复习：今天」；不再出现零基编号。
- 计划标签 `title` 原为 `due_at`（课程条目是 `due_day` 日期字符串）经 `new Date()` 按 UTC 零点解析、在 Asia/Shanghai 显示成 `2026/11/9 08:00:00`，不是具体到期时刻；现改为「到期日：2026/11/9（按天安排，非具体时刻）」。
- 新增 `.memory-tag.level-0..3` 配色，与词典四级一致。

四、数据核对（未改课程文件）

- 线上与本地课程均为 `foundation_30_groups_course_v2.json`（30 组，690 项 = 300 词 + 30 重点 + 60 必背句 + 300 迁移）。
- `early`：`chinese_meanings: ["早的","早地"]`、`part_of_speech: ["副词"]`；卡片「早的；早地」是 `normalize_course` 用「；」拼接所得，不是拼写错误。词性与义项混用来自课程数据本身；旧版 `foundation_30_groups_course.json` 为 `["形容词","副词"]`，v2 只保留「副词」。未改课程文件。
- 释义卡字段核对：英文、中文、词性、美式音标、音节与重音、例句+翻译、常用搭配、词形变化由现有接口下发并在卡上显示；记忆联想与词根词缀在 v2 的 300 词中全为空，按「有才显示」不出现；组重点 `required_material` 在组内「规则/搭配」条目卡显示，单词卡不重复显示。

五、构建与验收

- `index-Bj4T9xEr.js`（226,561 B，sha256 `A0E3B141…53A6`）、`index-BPnkd4FM.css`（84,939 B，sha256 `FF9C2687…6952`）、`index.html`；线上与本地 SHA256 一致，旧 assets 已删除。
- 构建产物 grep：`mini-pie` 0、`MiniPie` 0、`QUADS` 0。
- service active；公网 `/eng/`、JS、CSS、`/eng/api/health` 均 200；journal 无异常。
- 未运行仓库测试、未登录做真机点击验收、未推 Git。

## 2026-11-09 手机软键盘开合整页跳动：视口高度与可视视口平移修复（已部署）

一、实际根因

- `useViewport.ts` 每帧把 `visualViewport.height` 写进 `--app-height`，手机端 `.shell.study-mode` 又用这个变量做整屏高度：键盘一弹出/收起，整个 fixed 壳和内部 flex 列都跟着改高度，属于「整页重排」，不只是底部工具条动。
- 同一函数把 `visualViewport.offsetTop` 写进 `--app-top`，壳用 `top:var(--app-top)` 定位：iOS 键盘动画期间可视视口会短暂平移，`offsetTop` 一变，整块 fixed 页面就整体上下位移，键盘收起再跳回。
- `[data-keyboard-open=true]` 还会切换壳的 `padding-bottom`（安全区 ↔ 0，后被 `max(0, safe - inset)` 覆盖），底部栏在开合瞬间额外抖一下。
- 拼写输入框在 `.memo-writing` 里垂直居中，写作区随壳高度收缩时输入框被推着上下移动；输入框偏低时 iOS 还会平移可视视口去露出它，形成第二次跳动。
- 未使用 `window.scrollTo` / `scrollIntoView`；输入聚焦已是 `focus({preventScroll:true})`。手机端底部栏是 `position:static`，不是 fixed/sticky 引起的。

二、改动

- `frontend/src/useViewport.ts`
  - 新增布局高度基线：只在键盘收起（且焦点不在 `.memo-writing`）时接受新的布局高度，键盘期间只增不减；`--app-height` 因此冻结在布局视口高度，键盘开合不再改整屏高度。
  - `--keyboard-inset = layoutHeight - visualViewport.height`，只用于抬底部工具条。
  - `--app-top` 固定为 `0px`，不再跟随 `visualViewport.offsetTop`；`orientationchange` 时重置基线。
- `frontend/src/style.css`
  - `.shell.study-mode` 的 `top` 由 `var(--app-top,0px)` 改为 `0`。
  - 删除键盘开合时切换 shell `padding-bottom` 的两条规则，安全区恒定。
  - `.memo-study.is-writing .memo-writing` 改为 `justify-content:flex-start`，顶部留 `clamp(6px,4vh,40px)`，输入框固定在题面下方，键盘开合不再移动。
  - 新增 `.memo-study.is-writing .memo-bottom{transform:translateY(min(0px, env(safe-area-inset-bottom) - var(--keyboard-inset)))}`：只抬底部工具条，停在键盘上沿；键盘收起时为 0。
- `frontend/index.html`：viewport 增加 `interactive-widget=resizes-visual`，锁定 Android Chrome 只缩可视视口、不缩布局视口。
- 桌面端不受影响：这些规则都在 `(max-width:700px)` / `(max-width:1000px) and (max-height:500px)` 内，`--app-height/--app-top/--keyboard-inset` 也只被这些媒体查询消费。

三、手机预期

- 弹出/收起键盘时，顶部导航、题面、中文释义位置不变，不再整页上下跳。
- 拼写输入框固定在题面下方，聚焦不再弹跳；单词格与输入光标仍按 slot 实时对齐（`WordSpelling.position()`）。
- 底部「看答案 / 键盘 / 播放」工具条跟随可视区域，键盘打开时抬到键盘上沿，不被遮住也不被顶出屏幕。
- 键盘收起后工具条回到屏幕底部，页面高度与滚动位置回到原状态（壳 `top` 恒为 0，无残余平移）。
- 桌面布局与交互不变。

四、构建与验收

- `index-Bczjdz7B.js`（226,790 B，sha256 `77755E41…CD50`）、`index-DTyxX4uy.css`（84,868 B，sha256 `CCFFB2E9…D167`）、`index.html`（sha256 `EA6B8283…4765`）；线上与本地 SHA256 一致，旧 assets 已删除。
- 公网 `/eng/` 200 且引用新 assets；CSS 含 `min(0px,calc(env(safe-area-inset-bottom` 与 `justify-content:flex-start`；JS 含 `--app-top`、`orientationchange`、`.memo-writing`、`keyboardOpen`；`/eng/api/health` 200；service active；journal 无异常。
- 未做真机软键盘验收（无手机端自动化），验证范围为构建产物、线上资源与接口；未推 Git。

## 2026-11-09 学习卡自评键位改为 1=最高档（已部署）

一、改动

- `frontend/src/Study.tsx`：`memo-bottom` 自评按钮改为 1 → 2 → 3 从左到右。
  - 单词 / 词块：`1 熟悉`、`2 认识`、`3 模糊`（值为 `familiar` / `remember` / `fuzzy`）。
  - 句子 / 迁移案例 / 规则 / 语法 / 搭配：`1 迁移`、`2 认识`、`3 模糊`（值为 `transfer` / `remember` / `fuzzy`）。
  - 按键提示仍取 `p.keys.clear` / `hard` / `forgot`，与实际按键一致；`aria-pressed`、`feedback-selected`、回看态对勾仍按后端值比对，不受重排影响。
- `frontend/src/main.tsx`：数字键映射同步改为 `keys.clear → familiar|transfer`、`keys.hard → remember`、`keys.forgot → fuzzy`；空格、输入框内不拦截、回看态等逻辑不变。
- `frontend/src/keybindings.tsx`：快捷键设置文案改为 `熟悉 / 迁移（自评）`、`认识（自评）`、`模糊（自评）`，与按钮提示一致。
- 后端状态值与课程数据未改。

二、未动的一致性差异（待用户决定）

- 学习卡：`熟悉/迁移 → 认识 → 模糊`（快捷键顺序，由深到浅）。
- 词典展开的状态编辑器：`模糊 → 认识 → 熟悉/迁移`（由浅到深，`CourseContent.tsx` 本轮未改）。
- 两处方向相反；本轮按要求只改学习卡，报告里给出对比。

三、构建与验收

- `index-DuqbRC1-.js`（226,790 B，sha256 `68748355…967B`）、`index-DTyxX4uy.css`（84,868 B，sha256 `CCFFB2E9…D167`，本轮未变）、`index.html`（sha256 `8CC0226F…0E4A`）；线上与本地一致，旧 JS 已删除。
- 公网 `/eng/` 200 且引用新 assets；线上 JS 含 `[["familiar","…]` 与 `[["transfer","…]` 数组；`/eng/api/health` 200；service active；journal 无异常。
- 未做真机点击验收；未推 Git。

## 2026-11-09 后端状态/等级只读审查与复习间隔档位修复（已部署，未改数据）

一、状态值与等级档位（实际值来自线上 `learning.db` 只读查询）

| 状态值 | 中文含义 | 等级档位 | 使用位置 |
| --- | --- | --- | --- |
| `new` | 未学（尚未点开） | 0 未学 | `user_learning_state.status` 默认值；`next_item` bucket 3；`levelOf` → 0 |
| `learning` | 已点开、当日首次未自评 | 引入中（四级之外） | `introduce` 写入；`next_item` bucket 0；前端显示「已看过、未自评」 |
| `fuzzy` | 模糊 | 1 模糊 | `_next_state` 选模糊落地；`levelOf` / `LEVEL` → 1 |
| `relearning` | 模糊（从熟悉/迁移跌回，次日再练） | 1 模糊 | `_next_state` 最高档选模糊时；`levelOf` → 1 |
| `remember` | 认识 | 2 认识 | `_next_state` 选认识；`MEMORY_GAPS` |
| `familiar` | 熟悉（单词最高档） | 3 熟悉/迁移 | `submit` 单词允许值；`_next_state` 最高档 |
| `transfer` | 迁移（句子/迁移案例/规则/语法/搭配最高档） | 3 熟悉/迁移 | `submit` 非单词允许值；`_next_state` 最高档 |
| `done` | 已完结 | —（仅过滤） | 仅出现在 `status!='done'` 过滤；代码不写入，线上 0 行 |

线上实际计数：`new 683 / fuzzy 4 / familiar 2 / remember 1`，合计 690；`learning`、`relearning`、`transfer`、`done` 当前 0 行；无未知状态值。事件表 `confidence` 仅 `fuzzy 10 / familiar 2 / remember 1`；`pre_state.status` 仅 `learning 7 / fuzzy 6`。

二、`submit` / `overwrite` 流转（修复后）

- 选模糊：`familiar/transfer → relearning`（次日复习）；其余 → `fuzzy`（当天重练）；`interval_index=0`。任何情况下都不会升档。
- 选认识：
  - 当前 `familiar/transfer/relearning/fuzzy` → `remember`、`idx=0`、2 天后（由最高档降到中档，符合等级）。
  - 当前已是 `remember`：当天第一次保持档位并排当天重练；当天第二次 `idx+1`，按 `2/5/10/30/90/120`。
  - 当前 `new/learning`：第一次 → `learning`（当天重练），第二次 → `remember`、`idx=0`、2 天。
- 选熟悉/迁移：先记录 `was_top = status in ('familiar','transfer')` 再赋值状态；`was_top` 时 `idx+1`，否则 `idx=0`，按 `10/30/60/90/120`。不会被降回认识。

三、修复的两处间隔缺陷

1. 首次升到熟悉/迁移被当成第 2 阶（30 天）。原代码先写 `status='familiar' if ... else 'transfer'`，再用 `if status in ('familiar','transfer')` 判断是否已经是最高档——条件恒真，`else 0` 永不执行：从 `fuzzy/new/learning` 第一次选熟悉/迁移即 `idx=1` → 30 天，跳过 10 天。现改为赋值前记录 `was_top`。线上证据：2 条 `familiar` 均由 `fuzzy(prev idx 0)` 升来、`interval_index=1`、间隔 30 天。
2. 「认识」档第 2 阶起无法前进。原代码对成熟 `remember` 条目：当天第一次认识写 `status='learning'`，当天第二次认识落到 `else:idx=0`，间隔回到 2 天，`MEMORY_GAPS` 中 index≥1 的档位不可达。现改为「已是 remember 时当天第一次只排当天重练、不改状态」，第二次按 `status=='remember'` 正常 `idx+1`。线上证据：唯一 `remember` 由 `fuzzy` 升来、`idx=0`。

四、间隔与日历日

- `MEMORY_GAPS=(2,5,10,30,90,120)` 用于认识档；`TRANSFER_GAPS=(10,30,60,90,120)` 用于熟悉/迁移。
- `due_string` 用日期加法 `datetime.fromisoformat(day).date()+timedelta(days=gap)`，当天日期按 Asia/Shanghai（`ZONE=utc+8`）取；不按 UTC、不按小时漂移。
- 档位由数值 `interval_index` 决定，没有状态字符串序比较；`min(idx+1,len(GAPS)-1)` 封顶。
- 服务器上用临时数据跑隔离状态机脚本，9 条断言全部通过：fuzzy→familiar(0,10天)、familiar0→familiar(1,30天)、familiar3→transfer(4,120天)、fuzzy→remember(0,2天)、remember4 当天第一次（保持 remember、idx 4、当天到期）、remember4 当天第二次（idx 5、120天）、remember0 当天第二次（idx 1、5天）、fuzzy→fuzzy（当天）、familiar→relearning（idx 0、次日）。

五、队列优先级

- bucket：0 = 当天已引入未自评；1 = 更早日期已到期；2 = 当天重练（`repeat_after_no` 到期且 `fuzzy_today<=1`）；3 = `new`；4 = 兜底。
- 同一 bucket 内按 `u.created_at, i.group_position, i.item_position`，不按等级：既不会把低等级条目因「等级低」提前，也不会让高等级优先——这是既有设计选择，不是等级错乱。
- 当天模糊两次的条目被 `fuzzy_today<=1` 排除，避免单个单词霸占队列；未发现按 `status` 排序的等级比较。

六、`familiar` 与 `transfer` 是否被区别对待

- 状态机内始终同档：顶部档分支、`was_top`、模糊跌回、`overwrite` 回滚都成对判断 `('familiar','transfer')`，间隔同用 `TRANSFER_GAPS`。
- 唯一区别是允许值由题型决定（`word` 只收 `familiar`，其它只收 `transfer`），不是等级差异；二者均可继续 `idx+1`，也都会被模糊降到 `relearning`。
- 前端 `CourseContent.levelOf`、`RecentHistory.LEVEL` 都把二者映射为 3。

七、其它观察（未改，仅报告）

- 旧接口 `POST /api/feedback` 已删除（含课程条目映射），详见下一节。
- `/api/user-courses/summary` 的 `due` 计数已改为只算真正到期（见下一节）。
- 词典展开的状态编辑器顺序已与学习卡统一为由浅到深（见下一节）。

八、备份与验收

- 改动文件：`.tools/github-ether/eng-app/backend/user_courses.py`（仅 `_next_state`），本地与线上 sha256 均为 `6F36FBCD02A6C48BA085A3A425C4D53AF6E87A436C8DB4773C8471F5815098A4`，21500 B。
- 线上旧文件备份：`/var/lib/pels/before-statefix-20261109.py`。
- `pels-english` active；`https://kannao.top/eng/api/health` 200；journal 无异常。
- 数据未改：审查查询全部走 `file:/var/lib/pels/learning.db?mode=ro` 只读 URI，状态机验证使用临时数据；`learning.db` 状态行数与 `before` 一致。
- 未运行仓库测试、未推 Git。

## 2026-11-09 自评顺序统一、旧反馈接口移除、三段统计与每日额度接入（已部署）

一、自评按钮统一为「由浅到深」

| 界面 | 左 → 右 | kbd 提示 |
| --- | --- | --- |
| 学习卡（单词/词块） | 模糊 / 认识 / 熟悉 | 3 / 2 / 1 |
| 学习卡（句子/迁移案例/规则/语法/搭配） | 模糊 / 认识 / 迁移 | 3 / 2 / 1 |
| 词典状态编辑器 | 模糊 / 认识 / 熟悉或迁移 | 无按键提示 |

键位语义不变（1=最高档、2=认识、3=模糊），只调整按钮排列与提示位置；`aria-pressed`、`selectedFeedback` 复位、回看态按键位取值，未受影响。

二、删除旧 `/api/feedback`

- 删除 `@app.post('/api/feedback')` 路由，以及课程条目映射 `clear→remember / hard→fuzzy / forgot→熟悉|迁移`。
- `testMode.tsx` 的 `STUDY_POSTS` 白名单同步移除 `/api/feedback`。
- 核查：前端 `learningFetch` 无调用、文档无调用示例、装饰器计数为 0。
- 保留内部函数 `feedback()`（旧知识项纠评），因为 `test_workflow.py`、`test_curriculum_engine.py`、`test_focus_training.py`、`test_group_learning.py` 仍调用它；课程条目已无法走这条路径。

三、进度统计三段：未学 · 复习 已完成/上限 · 新学 已完成/上限

- `GET /api/user-courses/summary` 新增 `unlearned`、`review_done`、`review_limit`、`new_done`、`new_limit`；`due` 改为只算真正到期（`status NOT IN ('new','done')` 且 `due_day<=今天`），并保留 `overdue`、`today_done`、`total`、`states`。
- 口径：未学=`status='new'`；复习=今天有自评事件且首条事件早于今天（按条目去重）；新学=今天首次引入（尚无事件）或首条事件在今天。日历日按 Asia/Shanghai。
- 重叠规则：今天引入又当天复习的条目会同时计入「复习」和「新学」，所以三段之和不必等于总数。
- 前端 `UserCoursePlan`、`UserCourseProfile` 显示为 `未学 X · 复习 已完成/上限 · 新学 已完成/上限`。

四、每日额度真正接入自定课程队列

- 设置位置：`app_settings` 表，键名 `daily-review-limit` / `daily-new-limit`（JSON 数值）；`study_settings()` 每次请求现读，保存后立即生效，无需重启。
- 修复前：`/api/user-courses/next` 调用 `user_courses.next_item(c,now())` 未传额度，这两个设置只作用于主线（scheduler/group_learning），自定课程队列完全不封顶。
- 修复后：`next_item(c,stamp,review_limit,new_limit)`；按当天已发放数（`issued_counts`：`seen_day=今天`，首条事件更早算复习，否则算新学）封顶，超出的留到次日。
- 优先级不变：当天引入未自评 → 到期复习 → 当天重练 → 新内容；额度只拦「尚未发放」的条目，已发放条目的重练不重复占额度。
- `/api/user-courses/introduce` 返回下一题时同样带额度。
- 隔离库断言：复习上限 1 时评完 r1 后 r2 不再发；新学上限 1 时 n2 不再发；新学额度用尽后复习仍可发；不传额度时行为与旧版一致。

五、线上只读实测（2026-11-09，未写库）

- `app_settings` 实际只有 `courses-cleared-v1=1`、`interface-theme="light"`，没有 `daily-review-limit` / `daily-new-limit` 行，因此生效值为默认 30 / 10。界面里看到的 50/50 未落库（输入框在 blur 时才保存，也可能保存在另一套本地环境）。
- 当前三段：未学 679 · 复习 0/30 · 新学 11/10（今天已学 11 条，超出默认上限 1 条，属上限生效前的历史；之后按上限封顶）。
- 状态分布：`new 679 / fuzzy 6 / remember 2 / familiar 2 / learning 1`。
- 在设置里保存 50/50 后立即按 50/50 生效。

六、部署与验收

- 前端：`index-CKQ5XUvB.js`（227,036 B，sha256 `7AF890CF…C137`），CSS 未变 `index-DTyxX4uy.css`；index 已引用新 JS，旧 `index-DuqbRC1-.js` 已删除。
- 后端：`user_courses.py` sha256 `07AAEEBC…95B9`；`app.py` sha256 `437313DC…798A`；旧文件备份 `/var/lib/pels/before-feedback-summary-20261109.py`、`/var/lib/pels/before-dailylimits-20261109.py`。
- `pels-english` active；`/eng/api/health` 200、`/eng/` 200、`/eng/assets/index-CKQ5XUvB.js` 200；journal 无异常。
- 未改 `learning.db` 数据；未跑仓库测试；未推 Git。

七、释义卡冗余请求修复（2026-11-09）

- 现象：控制台出现 `net::ERR_ABORTED` 指向 `/eng/api/knowledge/{id}?visible=true`。
- 原因：`KnowledgeContent` 挂载时父组件 `Study` 的 metadata effect 尚未执行，`initial` 还是旧值或空，组件先自行请求；随后父组件把 `/api/user-courses/next` 内联的 `knowledge` 写入 metadata，`initial` 变化触发 effect cleanup，`AbortController` 立刻 abort。nginx 侧该路径当天 49 次全部 499、0 字节，后端无完成日志。
- 修改：`Study.tsx` 直接把 `initial={q.knowledge||metadata}` 传入并跟踪 `metadataLoading`；`KnowledgeContent.tsx` 在父组件加载中不发请求，兜底请求去掉无作用的 `?visible=true`。后端 `/api/knowledge/{id}`（含课程条目兜底）保留。
- 本地验证：用构建产物 + 预览桩（`/api/user-courses/next` 返回一张内联 `knowledge` 的 learn 卡）打开今日学习，释义卡完整显示，网络请求无 `/api/knowledge`，无「正在读取知识说明…」占位。
- 线上产物：`index.html` sha256 `F60E9649…A803`；`assets/index-BxfX3t4s.js`（238,696 B）sha256 `2073FF3E…22AF`；旧 `index-DMKxqTPJ.js` 已删除；CSS 未变。备份 `/var/www/pels-static/.eng-before-knowledge-abort-20261109`。
- 本次未改后端与 `learning.db` 数据；未推 Git。


八、拼写/自评标题垂直留白与两行标题（2026-11-11）

- 现象：拼写阶段标题贴着工具栏下沿，看着太靠顶；单词卡（标题下有音标行）与句子/迁移卡（该行为空）两种卡片标题位置不一致。
- 原因：`style.css` 里 `.study-mode .memo-heading` 桌面固定 118px、手机 70px（再叠加 `.heading-stack{transform:translateY(-5px)}`），标题槽位 `.heading-stack` 只有 52px/30px 一行高，`align-items:center` 在这么矮的槽里几乎贴顶；另外 `.memo-heading h2{white-space:nowrap}` 强制单行。
- 修改（只改前端两个文件）：
  - `frontend/src/style.css` 文件末尾新增统一标题槽位：`.study-mode .memo-heading` 高 160px、`padding:30px 20px 14px`；`.heading-stack` 改为 `grid-template-columns:minmax(0,1fr);grid-template-rows:75px 24px`（75px = 两行 30px/1.25 标题，24px 永久预留音标行）；`.heading-stack>h2` 允许换行（`white-space:normal;text-overflow:clip`）、`max-height:75px`、居中。手机分支为 98px 高、`grid-template-rows:55px 20px`、22px 字号；短屏桌面（`min-width:1001px and max-height:650px`）另有 120px / 24px 字号分支。
  - `frontend/src/Study.tsx` 的 `FittedHeading`：由「二分缩小到一行」改为「按原字号排版，允许两行；用 Range 行盒数统计行数，只有超过两行才二分缩小字号，最小 13px，仍超过两行由 `max-height` 截断」。
  - 音标行为空时仍保留 24px/20px 行高，仅 `visibility:hidden`，因此单词卡与句子卡槽位高度、标题起点完全一致。
- 键盘稳定性：标题区全部是固定 px，不读 `--app-height`/`visualViewport`，也不随视口高度重算；`--app-height` 冻结与 `.memo-writing{flex-start + clamp()}` 的方案未改，键盘开合仍只抬高底部工具条。
- 本地验证（构建产物 + 无头 Chrome 量取 `getBoundingClientRect`）：桌面单词卡/句子卡/有音标行/两行标题四种情况 `headingH=160`、`titleTop=55`、音标行 `pronTop=116`；手机（500px 宽）对应为 `98 / 30 / 72`。两行标题实测 `titleH=75`（桌面）、`55`（手机），不再溢出到释义条。
- 线上产物：`index.html` sha256 `2FFE7482…2D5B`；`assets/index-C3gp7Pxq.css`（88,219 B）sha256 `09C75E2C…4D5E`；`assets/index-CAK-1h6W.js`（238,824 B）sha256 `FDCA227B…7090`；旧 `index-BxfX3t4s.js`、`index-DhL2hLse.css` 已删除。备份 `/var/www/pels-static/.eng-before-recall-title-20261111`。
- 线上确认：`curl https://kannao.top/eng/assets/index-C3gp7Pxq.css` 可命中 `grid-template-rows:75px 24px`、`max-height:75px;overflow:hidden;text-align:center;font-size:30px`、`max-height:55px;font-size:22px` 三段；`/eng/api/health` 200，`pels-english` active。本次未改后端、未改 `learning.db`、未推 Git。

九、规则/搭配/语法焦点条补例句中文（2026-11-11）

- 现象：30 条 focus 卡（每组第 11 项）在拼写阶段的中文提示是规则名或英文式标题，学习者无法据此写出英文例句；其中 g13p10 的提示是 `spend time doing、spend money on`，连中文都没有。
- 数据：`backend/resources/foundation_30_groups_course_v2.json` 的 30 个组各补 `target.correct_example_zh`（`correct_example_en` 的自然中文翻译）与 `target.common_mistake_zh`（错句的中文含义与错误点；`correction` 本来就是中文，直接复用）；第 14 组（g13p10）另把 `target.chinese` 由 `spend time doing、spend money on` 改为「花时间做某事用 spend time doing，花钱在某物上用 spend money on」。文件保持原 CRLF 行尾，改动 62 行（30+30 新增、1 处改写）。本地与发布目录两份文件一致，sha256 `1350EFAB…8802`。
- 后端：`user_courses.py::_items` 里 focus 的 prompt 由 `t['zh']` 改为 `t.get('correct_example_zh') or t['zh']`，规则名仍留在 payload 供卡片标题使用；`app.py::_user_course_question` 的 focus 分支增加 `details.title`（规则名）、例句 `zh`，并把错句写成「英文错句 —— 中文说明」。
- 前端：`KnowledgeContent.tsx` 新增一行「规则名称：…」，讲解卡同时显示规则名与例句中文；拼写阶段仍按原逻辑无条件显示 `q.prompt`（现在即例句中文），`Study.tsx` 未改。
- 线上库：只 UPDATE `user_course_items` 中 30 条 `item_type='focus'` 的 `prompt` 与 `payload`（payload 内新增 `correct_example_zh`/`common_mistake_zh`，并同步 `chinese`/`zh`）。与部署前快照逐行比对：690 行里只有这 30 行不同，`answer` 0 处变化；`user_learning_state` 690 行签名 `cf0f43c3…f4f2` 与快照完全一致；`user_learning_events` 88、`answers` 0、`progress` 0 均未变，未重置任何进度。
- 产物：`index.html` 931 B sha256 `85028073…F3CC`；`assets/index-DRiAUBpq.js`（238,946 B）sha256 `A1DF5EA7…B8A8`；`assets/index-C3gp7Pxq.css` 未变；旧 `index-CAK-1h6W.js` 已删除。后端 `app.py` sha256 `9A309230…7EA2`、`user_courses.py` `AD17B9D5…E5F8`、`resources/foundation_30_groups_course_v2.json` `1350EFAB…8802`。
- 备份：数据快照 `/var/lib/pels/before-zh-example-20261111.db`（118,337,536 B，600，`integrity_check=ok`）；静态 `/var/www/pels-static/.eng-before-zh-example-20261111`；后端 `/opt/pels/.before-zh-example-20261111/{app.py,user_courses.py}`。
- 验收：`pels-english` active、journal 无 error/traceback；本机 `api/health` 200；公网 `/eng/` 200 且引用新 JS、`/eng/assets/index-DRiAUBpq.js` 200（238,946 B，sha256 与构建一致）、`/eng/assets/index-C3gp7Pxq.css` 200、`/eng/api/health` 200、未登录 `/eng/api/user-courses/summary` 与 `/eng/api/settings` 均 401。
- 另用隔离库副本直接调用部署后的 `_user_course_question` 复核：g1p10 返回 prompt「我的老师在城里上班，我的朋友在学校读书。」、`details.title`「谓语唯一：一个简单句只留一个核心谓语」、例句 `{en,zh}`、`common_errors`「英文错句 —— 中文说明」；g13p10 返回 prompt「我每天早上花一个小时读英语。」、`group_title`「spend time / money doing：花时间、花钱做某事」、`title` 为中文说明。
- 未覆盖：未在已登录线上浏览器逐条点开 30 张卡；未跑仓库测试；未推 Git；未改 `portfolio/index.html`。

十、必背句文本替换修复与「已复习」排除模糊（2026-12-10）

- 根因：2026-11-22 的句子改写更新了 `user_course_items` 与线上课程资源，但没有同步 `user_courses.source_json`/`user_course_groups.payload`，也没有处理 `user_learning_state`/`user_learning_events`；28 条必背句 item 文本与课程源不一致，其中 5 条有学习记录，旧句进度被同一 item_id 的新句继承。
- 数据修复：线上停服后以备份为基准执行单一事务。28 条必背句以当前 item 文本回写 `source_json` 与 `group payload`，三处 60 句逐条一致；5 条有学习记录的句子把旧状态和 31 条旧事件归档到 `user_course_sentence_rewrite_archive`/`user_learning_events_archive`，状态重置为 `new`（`due_day`/`seen_day` 为 NULL、计数 0），旧事件可查但不计入新句进度；其余 23 条只做文本对齐。690 条 item 未变，除这 5 条外的 685 条 state 逐行未变。
- 归档查询：`SELECT item_id,old_prompt,old_answer,new_prompt,new_answer FROM user_course_sentence_rewrite_archive;`；`SELECT item_id,day,confidence,created_at FROM user_learning_events_archive WHERE item_id='...' ORDER BY created_at;`。
- 代码：`day_exits()` 的 `review_done` 增加 `NOT FUZZY_TODAY_SQL`，当天点过「模糊」的条目仍按 `_next_state` 改期离场，但不计入「已复习」；`today_done` 仍为当天自评事件数。提交 `1352ed2`；线上 `user_courses.py` sha256 `ac78c429a1e8540728ef4e301752c77cf851ddea9e6eadca8c22d1666c6d00e1`，旧文件回滚副本 `/opt/pels/.before-fuzzy-review-count-20261210-2135/user_courses.py`（sha256 `26fc505f...`）。
- 备份：`/var/lib/pels/manual-before-sentence-reset-20261210-213042.db`（118,337,536 B，600，`integrity_check=ok`，sha256 `a687a8e1604380a5c9ec716c5878204eb3e5dbcbf85db059f343be7309ffd84c`）；21:23 的另一份备份同哈希。
- 部署：`systemctl stop pels-english` → 一致性备份 → 单事务改库 → 安装 `user_courses.py` → `systemctl start pels-english`。服务 active；本机 `api/health` 200；公网 `/eng/` 200、`/eng/api/health` 200、未登录 `/eng/api/profile` 401。
- 验证：活动事件 691→660，归档 5 条/31 事件；5 条 state 全部为 `new`、活动事件 0；60 条必背句 item/source/group 三处一致；修复前数据上 `day_exits.review_done` 1→0，修复后线上 `review_done=0`、`today_done=2`（12-10 fuzzy 事件已归档）；`review=96`、`overdue=94`、`new_backlog=588`、`unlearned=588`。
- Git：代码提交 `1352ed2`、说明提交 `2dd6220`。推送未完成：本机直连 `github.com` 被网络重置，`ghfast.top` 镜像返回“Invalid username or token”，服务器镜像无推送凭据；线上已部署 `1352ed2` 对应文件，待在有 GitHub 凭据的环境执行 `git push origin main`。未在已登录线上浏览器逐条点开 30 组；未跑仓库全量测试；未改 `portfolio/index.html`。

