'use strict';
/* 英文界面：界面文字的源头是中文，这里在渲染之后把页面上的中文换成英文。
   语言默认跟随系统，可在“更多”里切换；选择只存在这台设备上（localStorage 的 kcal.lang）。
   用户自己的数据（食物名、品牌、备注）不翻译。 */
const I18N = (() => {
  let pref = 'auto'; try { pref = localStorage.getItem('kcal.lang') || 'auto'; } catch { }
  const lang = pref === 'auto' ? (/^zh/i.test(navigator.language || 'zh') ? 'zh' : 'en') : pref;
  const set = v => { try { localStorage.setItem('kcal.lang', v); } catch { } location.reload(); };
  if (lang !== 'en') return { pref, lang, set };
  document.documentElement.lang = 'en';

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = { 一: 'Mon', 二: 'Tue', 三: 'Wed', 四: 'Thu', 五: 'Fri', 六: 'Sat', 日: 'Sun' };
  // 带数字或变量的句子：先按句式整句换
  const RULES = [
    [/^版本 (\S+)（页面是 (\S+)，没对上）$/, 'Version $1 (page is $2, mismatch)'], [/^版本 (\S+)$/, 'Version $1'], [/^正在识别… (\d+)%$/, 'Recognizing… $1%'], [/^正在准备识别数据… (\d+)%$/, 'Preparing recognition data… $1%'], [/^认出 (\d+) 行(?:，去掉 (\d+) 行杂字)?。认错的字直接在上面改。$/, (_, a, b) => `Read ${a} lines${b ? ', removed ' + b + ' junk lines' : ''}. Fix any misread text above.`], [/^去掉了 (\d+) 行杂字。$/, 'Removed $1 junk lines.'], [/^识别失败：(.*)。可以改用系统自带的“扫描文本”。$/, 'Recognition failed: $1. You can use the system Scan Text instead.'], [/^从苹果健康读到：(.*)$/, (_, s) => 'Read from Apple Health: ' + s.replace('活动', 'active').replace('静息', 'resting').replace('体重', 'weight').replace('体脂率', 'body fat').replace(/，/g, ', ')], [/^快捷指令出错：(.*)$/, 'Shortcut error: $1'], [/^第一次运行，系统会问是否允许读取健康数据，选允许。.*$/, 'On the first run iOS asks whether to allow reading Health data; choose Allow.'], [/^同步失败：(.*)$/, 'Sync failed: $1'], [/^出错了：(.*)$/, 'Something went wrong: $1'],
    [/(\d+)月(\d+)日/g, (_, m, d) => `${MON[m - 1]} ${d}`], [/周([一二三四五六日])/g, (_, w) => WD[w]],
    [/有 (\d+) 样食物还没有营养数据，没算进上面的数字。补全后会自动加上。/, '$1 item(s) have no nutrition data yet and are not counted above. They are added automatically once filled in.'],
    [/其中 饱和脂肪 (.+?) g　糖 (.+?) g　纤维 (.+?) g　钠 (.+?) mg/, 'incl. sat. fat $1 g  sugar $2 g  fiber $3 g  sodium $4 mg'],
    [/喷 ([\d.]+) 下 = /g, '$1 sprays = '], [/每下 ([\d.]+) g/, '$1 g per spray'],
    [/照抄昨天的(.+?)（(\d+) 样，(.+?) 千卡）/, "Copy yesterday's $1 ($2 items, $3 kcal)"],
    [/把(.+?)里现在的 (\d+) 样食材（含油）存成一道菜。/, 'Save the $2 items now in $1 (oil included) as one dish.'],
    [/记了 ([\d.]+) g (.+)$/, 'Logged $1 g $2'], [/照抄了 (\d+) 样/, 'Copied $1 items'], [/记到(.+?)了$/, 'Added to $1'],
    [/(\d+) 样，(\d+) 样待补全/, '$1 items, $2 pending'], [/待补全 (\d+) 样/, 'Pending: $1'], [/共 (\d+) 样/, '$1 items'], [/(\d+) 样食材/, '$1 ingredients'], [/^(\d+) 样$/, '$1 items'],
    [/上次 ([\d.]+) (\S+)/, 'last $1 $2'],
    [/每 100 (g|ml)：(.+?) 千卡，脂肪 (.+?) g/, 'per 100 $1: $2 kcal, fat $3 g'], [/每份 (.+?) 千卡，脂肪 (.+?) g/, 'per serving: $1 kcal, fat $2 g'],
    [/和包装对一下：每份 ([\d.]+) (g|ml) = /, 'Check against the label: per serving of $1 $2 = '], [/和包装对一下：每 100 (g|ml) = /, 'Check against the label: per 100 $1 = '], [/和包装对一下：每份 = /, 'Check against the label: per serving = '],
    [/1 份 ([\d.]+)(g|ml)/, '1 serving $1$2'], [/整包 (\d+)(g|ml)/, 'Whole pack $1$2'], [/^([\d.]+) 份$/, '$1 serving'],
    [/还差 ([\d.]+) (\S+?)，还剩 (\d+) 天。/, '$1 $2 to go, $3 days left. '], [/还差 ([\d.]+) (\S+?)，今天是目标日。/, '$1 $2 to go; today is the target date. '], [/还差 ([\d.]+) (\S+?)，目标日已经过了 (\d+) 天。/, '$1 $2 to go; the target date passed $3 days ago. '],
    [/比计划(快|慢) ([\d.]+) (\S+?)。/, (_, a, b, c) => `${a === '快' ? 'Ahead of' : 'Behind'} plan by ${b} ${c}.`],
    [/按这个日期，之后每周要(降|升) ([\d.]+) (\S+?)(?:，约体重的 ([\d.]+)%)?。/, (_, a, b, c, p) => `To hit this date you need to ${a === '降' ? 'lose' : 'gain'} ${b} ${c} per week${p ? ` (about ${p}% of body weight)` : ''}.`],
    [/还没有(.+?)读数，录一次就能看到进度。/, 'No $1 reading yet. Enter one to see progress.'], [/这段时间没有(.+?)读数。/, 'No $1 readings in this range.'], [/(体重|体脂率)目标 ([\d.]+) (\S+)/, '$1 goal $2 $3'],
    [/最近 14 天上秤 (\d+) 天(?:，连续 (\d+) 天)?。最右一格是今天。/, (_, n, s) => `Weighed in on ${n} of the last 14 days${s ? `, ${s} in a row` : ''}. The rightmost cell is today.`],
    [/自 (\S+) 以来，减掉的 ([\d.]+) (\S+) 里约 (\d+)% 是脂肪。/, 'Since $1: of the $2 $3 lost, about $4% is fat.'], [/自 (\S+) 以来的变化。/, 'Change since $1.'],
    [/^(\d+) 天没上秤了。不用补，今天称一次就行。$/, 'No weigh-in for $1 days. No need to catch up. Just step on the scale today.'],
    [/^一周掉了 ([\d.]+) (\S+)，太快了。.*$/, 'Down $1 $2 in a week. Too fast. I can replace an implant, not muscle you starved away. Eat enough today.'],
    [/^今天比上次重 ([\d.]+) (\S+)。别理它.*$/, 'Up $1 $2 from last time. Ignore it: water and salt lie. The 7-day average is still heading down.'],
    [/^连续 (\d+) 天上秤。能坚持.*$/, '$1 days in a row on the scale. I do not see many people keep records like that.'],
    [/^连续 (\d+) 天上秤。数据连得上.*$/, '$1 days in a row on the scale. Unbroken data is what lets me read you right.'],
    [/^七天均值比前一周低 ([\d.]+) (\S+)。方向是对的，照旧就行。$/, 'The 7-day average is $1 $2 below last week. Right direction. Keep doing the same.'],
    [/^目标已经走完 (\d+)%。剩下的路你知道怎么走。$/, '$1% of the way to the goal. You know how to walk the rest.'],
    [/这 (\d+) 天/, 'These $1 days'], [/记了 (\d+) 天/, 'logged $1 days'], [/（(\d+) 样待补全）/, ' ($1 pending)'], [/^(\d+) 天$/, '$1 days'], [/(\d+) 天前/, '$1 d ago'],
    [/赤字只统计摄入和消耗都有数据、并且已经过完的 (\d+) 天。/, 'Deficit only counts the $1 finished days that have both intake and burn data.'],
    [/今天还没过完，消耗只算到\s*(.*?)。/, 'The day is not over. Burn is counted up to $1.'],
    [/上次由 (.+?) 修改/, 'Last changed by $1'], [/(\S+) 于 (.+?) 更新了每日目标或长期目标。/, '$1 changed the daily targets or long-term goals on $2. '],
    [/(.+) 的消耗$/, 'Burn on $1'], [/当前数据来自(快捷指令|手动填写)，/, (_, a) => `Current data from ${a === '快捷指令' ? 'the Shortcut' : 'manual entry'}, `],
    [/(\d+) 张截图在仓库里等 AI 读取。.*$/, '$1 screenshot(s) in the repo are waiting for an AI. Tell any AI: "read the scale screenshots per AGENTS.md".'],
    [/食物库里没有“(.*?)”。/, 'Nothing in your food library matches "$1".'], [/正在查 (\d+)/, 'Looking up $1'], [/几个数据库都没有条码 (\d+)。/, 'No database has barcode $1. '],
    [/条码 (\d+) 里编的是.*$/, 'Barcode $1 encodes the weight and price of this one pack, so it changes every time and matches no fixed product. Search loose produce by name and weigh it on a kitchen scale.'],
    [/再点一次，删掉 (\S+)/, 'Tap again to delete $1'], [/摄像头打不开（(.*?)）。可以手动输入条码，或者拍一张照片。/, 'Cannot open the camera ($1). Type the barcode or take a photo instead.'],
    [/^(体重|体脂率)：起点、起点日期、目标日期都要填$/, '$1: start, start date and target date are all required'], [/^(体重|体脂率)：目标日期要晚于起点日期$/, '$1: target date must be after the start date'],
    [/最近 (\d+) 天每天的摄入和消耗，数值见下方表格/, 'Daily intake and burn for the last $1 days; values are in the table below'], [/最近 14 天里有 (\d+) 天上秤/, 'Weighed in on $1 of the last 14 days'],
    [/(体重|体脂率)目标完成 (\d+)%，按时间应完成 (\d+)%/, '$1 goal $2% done; $3% expected by now'], [/(体重|体脂率)变化，数值见下方读数/, '$1 change; values are in the readout below'],
    [/ 级$/, ''], [/ 岁$/, ' yr'], [/条码 (\d+)/, 'barcode $1'],
    [/每下 ([\d.]+) g$/, '$1 g per spray'], [/记到(.+)$/, 'Add to $1'], [/喷了几下油/, 'Oil sprays'],
  ];
  const EN = {
    '今天': 'Today', '趋势': 'Trends', '扫码': 'Scan', '身体': 'Body', '更多': 'More', '食物库': 'Food library', '千卡账本': 'Kcal Ledger',
    '只存在本机': 'On this device only', '同步中': 'Syncing', '同步失败': 'Sync failed', '待同步': 'Pending sync', '已同步': 'Synced',
    '已摄入': 'Eaten', '千卡': 'kcal', '目标': 'Target', '还剩': 'Left', '超出': 'Over', '还没设每日目标': 'No daily target set', '去设置': 'Set up',
    '脂肪': 'Fat', '碳水': 'Carbs', '蛋白质': 'Protein', '饱和脂肪': 'Sat. fat', '糖': 'Sugar', '膳食纤维': 'Fiber', '纤维': 'Fiber', '钠': 'Sodium', '热量': 'Energy', '其中': 'incl.',
    '消耗': 'Burn', '活动': 'Active', '静息': 'Resting', '赤字': 'Deficit', '盈余': 'Surplus', '来自 Apple 健康': 'from Apple Health', '还没有数据，点这里': 'No data yet. Tap here',
    '早餐': 'Breakfast', '午餐': 'Lunch', '晚餐': 'Dinner', '加餐': 'Snacks', '＋ 记一样': '+ Add item', '存为常做菜': 'Save as dish', '待补全': 'Pending', '等数据': 'awaiting data', '未命名': 'Unnamed',
    '搜食物库，或输入英文名查 USDA': 'Search your library, or type an English name for USDA', '喷油': 'Oil', '常做菜': 'Dishes', '新建': 'New', '最近吃过': 'Recent',
    '还没有记录。扫一个条码，或者搜一样食物开始。': 'Nothing logged yet. Scan a barcode or search for a food to start.', 'USDA 数据库': 'USDA database', '正在查…': 'Searching…',
    'USDA 里没查到。可以点上面的“新建”，按包装录入，或者交给 AI 补全。': 'Not found in USDA. Tap "New" above to enter it from the label, or hand it to an AI.',
    'USDA 只认英文。散装菜输入英文名，比如 broccoli raw、chicken breast raw。': 'USDA search is English only, e.g. broccoli raw, chicken breast raw.',
    '查生鲜和原料': 'Search produce & staples', '查带品牌的商品': 'Search branded products', '等 AI 补全': 'waiting for AI',
    '来源：': 'Source: ', '已核对': 'verified', '未核对': 'unverified', '未知': 'unknown', 'Open Food Facts（网友录入）': 'Open Food Facts (crowd-sourced)', '按包装手动录入': 'entered from the label', 'AI 补全': 'filled by AI', '中国条码接口': 'China barcode API',
    '查到了，数据还没和包装核对过。': 'Found. The data has not been checked against the package yet.', '这样食物还没有营养数据。可以先记下吃了多少，数据补全后自动算进去。': 'This food has no nutrition data yet. Log the amount now; it is counted once the data is filled in.',
    '对得上': 'Matches', '数字不对，改一下': 'Numbers are wrong, edit', '半份': '½ serving', '起个中文名，下次直接搜（可不填）': 'Add an alias to search by next time (optional)', '比如 西兰花': 'e.g. broccoli',
    '保存修改': 'Save changes', '删掉这条': 'Delete this entry', '改这样食物的数据': "Edit this food's data", '吃了多少': 'Amount eaten', '脂肪 g': 'Fat g', '碳水 g': 'Carbs g', '蛋白质 g': 'Protein g',
    '先校准喷壶': 'Calibrate the sprayer first', '每个喷壶一下喷出的油量差得很远，不校准就没法算准。把小碗放在厨房秤上归零，对着碗喷若干下，再读数。喷得越多，误差越小。': 'Sprayers differ a lot in how much oil one spray gives, so it must be calibrated. Zero a small bowl on a kitchen scale, spray into it a number of times, then read the weight. More sprays means less error.',
    '喷了几下': 'Number of sprays', '秤上是多少克': 'Grams on the scale', '比如 5.2': 'e.g. 5.2', '保存校准': 'Save calibration', '重新校准': 'Recalibrate', '去校准': 'Calibrate', '还没校准': 'Not calibrated', '少一下': 'One fewer', '多一下': 'One more',
    '橄榄油': 'Olive oil', '牛油果油': 'Avocado oil', '菜籽油': 'Canola oil', '芝麻油': 'Sesame oil',
    '还没有。把一餐的食材和油都记好之后，点那一餐下面的“存为常做菜”，下次一键带出。': 'None yet. Log a meal\'s ingredients and oil, then tap "Save as dish" under that meal to reuse it in one tap.',
    '整份': 'Whole', '一半': 'Half', '三分之一': 'One third', '四分之一': 'One quarter', '这次吃了多少': 'How much this time', '删掉这道菜': 'Delete this dish', '这道菜叫什么': 'Name of the dish', '比如 鸡胸肉炒西兰花': 'e.g. chicken and broccoli stir-fry',
    '保存': 'Save', '起个名字': 'Give it a name', '存好了，下次在“常做菜”里一键带出': 'Saved. Find it under "Dishes" next time',
    '新建食物': 'New food', '修改食物': 'Edit food', '名字': 'Name', '比如 海底捞番茄火锅底料': 'e.g. tomato hot pot base', '品牌（可不填）': 'Brand (optional)', '条码（可不填）': 'Barcode (optional)', '别名，方便搜索（逗号隔开）': 'Aliases for search (comma separated)',
    '懒得填数字？交给 AI': 'Skip the numbers? Hand it to an AI', '拍一张营养成分表，这样食物会进“待补全”队列。任何能读写数据仓库的 AI 都可以照着照片把数字填上，填好后这里自动更新。': 'Take a photo of the nutrition label and this food joins the "Pending" queue. Any AI with access to the data repo can fill in the numbers from the photo, and the app updates itself.',
    '拍营养成分表': 'Photograph the label', '已拍好，点这里重拍': 'Photo taken. Tap to retake', '给 AI 的备注（可不填）': 'Note for the AI (optional)', '比如 在 H Mart 买的，红色袋子': 'e.g. bought at H Mart, red bag', '先不填，交给 AI 补全': 'Skip for now, let an AI fill it in',
    '自己照着包装填': 'Enter it from the package', '下面的数字是按什么写的': 'The numbers below are per', '包装上的一份（知道一份多少克）': 'one serving on the package (size known)', '每 100 克或毫升': '100 g or ml', '一份，不知道多少克（按份记）': 'one serving, size unknown (log by serving)',
    '一份多少': 'Serving size', '比如 30': 'e.g. 30', '单位': 'Unit', '克 g': 'grams g', '毫升 ml': 'millilitres ml', '热量 千卡': 'Energy kcal', '饱和脂肪 g': 'Sat. fat g', '糖 g': 'Sugar g', '膳食纤维 g': 'Fiber g', '钠 mg': 'Sodium mg', '可不填': 'optional',
    '删掉这样食物': 'Delete this food', '填一下名字': 'Enter a name', '至少填热量和脂肪': 'Energy and fat are required', '填一下一份是多少克或毫升': 'Enter the serving size in g or ml', '保存了': 'Saved', '名字、条码、照片至少给一样': 'Give at least a name, a barcode or a photo', '进了待补全队列': 'Added to the pending queue', '删掉了，已经记过的不受影响': 'Deleted. Entries already logged are unaffected', '删掉了': 'Deleted', '照片读不出来': 'Could not read the photo',
    '把条码放进框里': 'Put the barcode in the frame', '关闭': 'Close', '或者手动输入条码数字': 'or type the barcode digits', '查': 'Go', '拍一张照片识别': 'Recognise from a photo', '正在打开摄像头…': 'Opening the camera…', '正在准备识别…': 'Preparing the scanner…', '对准条码，保持不动': 'Aim at the barcode and hold still',
    '正在识别照片…': 'Reading the photo…', '照片里没认出条码。靠近一点、别反光，再拍一次，或者手动输入。': 'No barcode found in the photo. Move closer, avoid glare and retake, or type it in.', '识别失败：': 'Recognition failed: ', '条码至少 8 位数字': 'A barcode has at least 8 digits', '这串数字的校验位不对，可能输错了一位，再看一眼': 'The check digit does not match. One digit may be wrong; look again', '没有授权': 'no permission', '这个浏览器不给网页用摄像头': 'this browser does not allow camera use',
    '这是超市的称重标签': 'This is a store weigh-label', '去搜索': 'Go to search', '先查 Open Food Facts…': 'Checking Open Food Facts…', '再查 USDA…': 'Checking USDA…', '再查中国条码接口…': 'Checking the China barcode API…',
    'Open Food Facts 没连上': 'Open Food Facts unreachable', 'USDA 没连上或查询次数用完': 'USDA unreachable or out of quota', 'USDA 没连上，或者查询次数用完了': 'USDA unreachable, or out of quota', '中国条码接口连不上，或者它不允许网页直接调用': 'China barcode API unreachable, or it does not allow calls from a web page', '中国条码接口出错': 'China barcode API error',
    '查到了商品名，': 'Found the product name, ', '数据库里有这个条码，': 'The barcode is in the database, ', '但没有完整可靠的营养数据。': 'but there is no complete, reliable nutrition data. ', '拍标签交给 AI，或者照着包装填。': 'Photograph the label for an AI, or enter it from the package.',
    '活动能量 千卡': 'Active energy kcal', '静息能量 千卡': 'Resting energy kcal', '网页读不到 Apple 健康。装好快捷指令后，这两个数字会每天自动写进来；也可以打开“健康”App 看一眼，手动填。': 'A web page cannot read Apple Health. Once the Shortcut is set up these two numbers arrive automatically each day; you can also read them in the Health app and type them in.',
    '每天摄入和消耗（千卡）': 'Daily intake and burn (kcal)', '摄入': 'Intake', '点柱子换一天': 'Tap a bar to change day', '没有记录': 'nothing logged', '没有数据': 'no data', '平均每天摄入': 'Avg daily intake', '平均每天脂肪': 'Avg daily fat', '平均每天蛋白质': 'Avg daily protein', '平均每天赤字': 'Avg daily deficit', '累计赤字': 'Total deficit', '逐日': 'Day by day', '日期': 'Date',
    '在数据仓库里对任意 AI 说“按 AGENTS.md 把 pending.json 补全”。补好后这里会自动清空。': 'In the data repo, tell any AI: "fill pending.json per AGENTS.md". This list clears itself once done.', '有标签照片': 'label photo attached', '没有照片': 'no photo', '自己填': 'Fill in myself', '搜食物库': 'Search the library', '没有匹配的食物。': 'No matching food.',
    '打开': 'Open', '每日目标': 'Daily targets', '数字由你自己定，也可以让 AI 按数据仓库里的 AGENTS.md 来改，改了这里会有提示。不填的那一项只记录，不画进度条。': 'You set the numbers. An AI can also change them following AGENTS.md in the data repo, and you will be told here when it does. Items left blank are logged without a progress bar.',
    '喷壶': 'Oil sprayer', '数据仓库（GitHub）': 'Data repo (GitHub)', '填好之后，记录会存成仓库里的 JSON 文件，任何 AI 都能读写。令牌只留在这台手机上。': 'Once filled in, your records are stored as JSON files in the repo, readable and writable by any AI. The token stays on this device only.',
    '用户名': 'Username', '仓库名': 'Repository', '访问令牌': 'Access token', '保存并同步': 'Save and sync', '现在只存在这台手机的浏览器里。': 'Currently stored only in this browser.', '上次同步失败：': 'Last sync failed: ', '上次同步：': 'Last sync: ', '还没同步过': 'Never synced',
    '这个仓库是公开的，里面的饮食和身体记录任何人都能看到。体脂秤截图不会上传。请换成私有仓库。': 'This repo is public: anyone can see your food and body records in it. Scale screenshots will not be uploaded. Switch to a private repo.',
    'USDA 密钥': 'USDA key', '密钥': 'Key', '不填也能用，但共用的演示密钥每小时只能查 30 次。免费申请：fdc.nal.usda.gov/api-key-signup': 'Works without one, but the shared demo key allows only 30 lookups an hour. Free key: fdc.nal.usda.gov/api-key-signup',
    '中国条码接口（可选）': 'China barcode API (optional)', '每下': 'Per spray', 'Open Food Facts 和 USDA 查不到时，再用这个地址查一次，主要用来认出 69 开头的国内商品。地址里用 {code} 代表条码，密钥写在地址里，只存在这台手机。': 'Used as one more lookup when Open Food Facts and USDA find nothing, mainly for mainland-China barcodes starting with 69. Put {code} where the barcode goes; the key is part of the URL and stays on this device.', '接口地址': 'Endpoint URL', '填入探数 API 的地址': 'Fill in the Tanshu API URL', '把地址里的 key 换成你自己的': 'Replace the key in the URL with your own',
    '备份': 'Backup', '导出全部数据': 'Export all data', '导入': 'Import', '导入完成': 'Import complete', '这不是本应用导出的备份文件': 'This is not a backup exported by this app', '用户名、仓库名、令牌都要填': 'Username, repository and token are all required', '两个数字都要填': 'Both numbers are required',
    '令牌无效或已过期': 'Token invalid or expired', '令牌没有这个仓库的权限，或请求太频繁': 'Token lacks access to this repo, or too many requests', '找不到仓库，或令牌没有写权限': 'Repo not found, or the token cannot write', '连不上 GitHub，稍后会再试': 'Cannot reach GitHub. Will retry later', '手机存储空间不够，这次改动没存上': 'Device storage is full. This change was not saved',
    '目标被改过': 'Targets changed', '理由：': 'Reason: ', '。理由：': '. Reason: ', '没有写理由。': 'No reason given.', '知道了': 'Got it', '去看每日目标': 'See daily targets',
    '最近读数': 'Latest reading', 'Apple 健康': 'Apple Health', '手动录入': 'manual entry', 'AI 读截图': 'AI from screenshot', '等待第一次读数': 'waiting for the first reading',
    'AI 时代，身体是你唯一能控制的变量和本钱。': 'In the age of AI, your body is the one variable you control, and your only capital.',
    '体重': 'Weight', '体脂率': 'Body fat', '肌肉量': 'Muscle', '去脂体重': 'Lean mass', '内脏脂肪': 'Visceral fat', '水分': 'Water', '骨量': 'Bone', '基础代谢': 'BMR', '身体年龄': 'Body age', '脂肪重量': 'Fat mass', '较上次': 'vs last', '首次读数': 'first reading', '没有读数': 'no reading', '级': '', '岁': 'yr',
    '医嘱': 'Doctor\'s note', '录入读数': 'Enter reading', '传体脂秤截图': 'Upload scale screenshot',
    '先上秤。没有读数，我什么都看不了。': 'Step on the scale first. Without a reading I have nothing to look at.', '到目标了。接下来的任务是守住它，这比减下来难。': 'Goal reached. The job now is to hold it, which is harder than getting here.',
    '这一周没怎么动。正常，身体不走直线。睡够，再看一周。': 'Barely moved this week. That is normal; bodies do not move in straight lines. Sleep well and look again in a week.',
    '模型每个月都在换代，你的身体只有你能升级。': 'Models get replaced every month. Your body only upgrades if you do it.', '别的变量轮不到你定，这一个归你。': 'The other variables are not yours to set. This one is.', '本钱不怕涨得慢，怕的是不记账。': 'Capital can grow slowly. What hurts is not keeping the books.', '你不用每天都赢，别连着输两天就行。': 'You do not have to win every day. Just do not lose two in a row.', '慢一点没关系，停下来才要紧。': 'Slow is fine. Stopping is what matters.',
    '今天能控制的': 'What you control today', '上秤': 'Weigh-in', '未称': 'Not yet', '点这里录入': 'tap to enter', '吃进去的': 'Eaten', '未记': 'Not logged', '去记一笔': 'log something', '消耗掉的': 'Burned', '没数据': 'No data', '点这里填': 'tap to fill in',
    '改目标': 'Edit goals', '设目标': 'Set goals', '定一个体重或体脂率的目标和日期，这里会显示走了多少、比计划快还是慢。': 'Set a weight or body-fat goal with a date, and this shows how far you are and whether you are ahead of plan.', '目标日': 'Target date', '起点': 'Start', '现在': 'Now', '（七天均值）': ' (7-day avg)', '已经到目标了。': 'Goal reached.', '和计划基本同步。': 'On plan.',
    '每周超过体重的 1%，掉的就不只是脂肪，肌肉也会跟着掉。把目标日期往后放一放更稳。': 'Above 1% of body weight per week you lose muscle along with fat. Moving the target date later is the steadier choice.',
    '本钱': 'Capital', '体重 = 去脂体重 + 脂肪': 'Weight = lean mass + fat', '有了体重和体脂率，这里会把体重拆开，看减掉的是脂肪还是肌肉。': 'With weight and body fat recorded, this splits your weight to show whether you are losing fat or muscle.', '记满两周后，这里会显示脂肪和去脂体重各变了多少。': 'After two weeks of data this shows how much fat and lean mass each changed.', '体脂秤靠电流估算，单次读数会飘，这里用的都是七天均值。': 'A body-fat scale estimates from electrical current and single readings drift, so everything here uses 7-day averages.',
    '变化': 'Change', '全部': 'All', '每次读数': 'each reading', '七天均值': '7-day average', '全部读数': 'All readings', '各项取最近一次': 'latest value of each',
    '照片对比': 'Photo compare', '加一张': 'Add one', '还没有照片。同样的光线、同样的姿势、同样的距离，每周拍一张，对比才看得出来。': 'No photos yet. Same light, same pose, same distance, once a week, so the comparison means something.', '再拍一张，就能左右对比了。': 'Add one more to compare side by side.', '相隔天数': 'days apart', '滑动': 'Slide', '并排': 'Side by side', '删掉右边这张': 'Delete the right one', '删掉这张': 'Delete this one', '再点一次确认删除': 'Tap again to confirm',
    '照片只存在这台手机的浏览器里，不上传、不同步。清掉网站数据或删掉主屏幕图标，照片也会一起没，重要的自己在相册里留一份。': 'Photos stay in this browser only: never uploaded, never synced. Clearing site data or removing the home-screen icon deletes them too, so keep a copy of the important ones in your photo library.',
    '左右拖动对比两张照片': 'Drag to compare the two photos', '左边的照片': 'Left photo', '右边的照片': 'Right photo',
    '秤上的其他项（有就填）': 'Other readings from the scale (if you have them)', '删掉这天的读数': "Delete this day's reading", '选一下日期': 'Pick a date', '至少填一项': 'Enter at least one value', '记下了': 'Recorded',
    '数字和日期由你定。只想设一项，另一项的目标留空。': 'You choose the numbers and dates. To set only one goal, leave the other target blank.', '起点日期': 'Start date', '目标日期': 'Target date', '不设就留空': 'leave blank to skip', '目标存好了': 'Goals saved',
    '加一张对比照': 'Add a comparison photo', '每次用同样的光线、姿势和距离，对比才准。同一天再加一张会替换掉原来的。': 'Use the same light, pose and distance each time. Adding another on the same day replaces the earlier one.', '这张是哪天拍的': 'Date this photo was taken', '拍照或从相册选': 'Take a photo or choose one', '照片存在本机了': 'Photo saved on this device', '照片读不出来，换一张试试': 'Could not read the photo. Try another',
    '先在“更多”里连上数据仓库，AI 才拿得到截图': 'Connect the data repo under "More" first, so an AI can get the screenshot', '数据仓库是公开的，截图不上传': 'The data repo is public; screenshot not uploaded', '还没确认仓库是私有的，先同步一次': 'Repo privacy not confirmed yet. Sync once first', '正在上传…': 'Uploading…', '传好了，等 AI 读取': 'Uploaded. Waiting for an AI to read it', '上传失败：': 'Upload failed: ', '文件冲突': 'file conflict', '网络问题': 'network problem',
    /*THEMES*/ '制图手册': "Manual White", '月面图': "Lunar Chart", '冥王星': "Pluto Haze", '太阳': "Solar Yellow", '土星': "Saturn Apricot", '信号橙': "Signal Orange", '火星': "Mars Rust", '宇宙海报': "Poster Crimson", '地球': "Earth Teal", '海王星': "Neptune Blue", '仙女座': "Andromeda Violet", '蓝图': "Blueprint", '原子时代': "Atomic Aqua", '平装封面': "Pulp Magenta", '铝壳': "Brushed Aluminium", '方格纸': "Graph Mint", '控制台': "Mission Console", '琥珀屏': "Amber Phosphor", '绿荧屏': "Green Phosphor", '黑洞': "Black Hole",
    '语言': 'Language', '外观': 'Appearance', '主题': 'Theme', '纸白': 'Paper', '月球': 'Moon', '土星': 'Saturn', '地球': 'Earth', '海王星': 'Neptune', '太阳': 'Sun', '橙': 'Orange', '火星': 'Mars', '赤红': 'Crimson', '冥王星': 'Pluto', '仙女座': 'Andromeda', '黑洞': 'Black hole', '沙岩': 'Sandstone', '深空': 'Deep space', '舱壁': 'Bulkhead', '苔原': 'Tundra', '背景图案': 'Background pattern', '已隐藏': 'hidden', '每个主题有自己的背景图案，慢慢移动。第一条往右更明显，拖到最左就是隐藏；第二条调图案的疏密；第三条调面板透出多少背景。': 'Each theme has its own slowly drifting background pattern. The first slider makes it stronger (all the way left hides it), the second sets how dense it is, the third sets how much of the background shows through the panels.', '图案大小': 'Pattern size', '识别库没下载下来，检查一下网络再试。也可以改用系统自带的“扫描文本”。': 'The recognition library did not download. Check your connection and try again, or use the system Scan Text instead.', "抄价签": "Price tags", "把价签上的字认出来，复制给 AI": "Read the text on a price tag and copy it for an AI", "价签上的字": "Text on the tag", "最准的办法是 iPhone 自带的识别：点一下下面的输入框，再点一下光标，选“自动填充”里的“扫描文本”，对准价签，点“插入”。": "The most accurate way is the iPhone's own recognition: tap the box below, tap the cursor again, choose AutoFill, then Scan Text, point at the tag and tap Insert.", "价签上的字会出现在这里，也可以直接打字、粘贴": "Text from the tag appears here. You can also type or paste.", "拍照识别": "Read from a photo", "扫条码加进来": "Add a barcode", "拍照识别的语言": "Photo language", "英文": "English", "中英文": "Chinese + English", "整理并复制": "Clean up and copy", "还原到整理前": "Undo clean-up", "清空": "Clear", "“整理”只删认错的杂字、并掉多余的空格，不改任何数字；价格和重量请和价签对一眼。复制的内容开头会加一句“超市价签（文字识别，可能有错字）”。文字只留在这台设备上。": "Clean-up only removes misread junk and extra spaces; it never changes a digit. Check prices and weights against the tag. The copied text starts with a line saying it came from text recognition and may contain errors. The text stays on this device.", "还没有文字": "No text yet", "整理后什么都没剩下，原文没动": "Nothing left after clean-up; the original is untouched", "整理好，已复制": "Cleaned up and copied", "整理好了，但没能复制。长按文字手动复制": "Cleaned up, but copying failed. Press and hold the text to copy it", "没有可以还原的": "Nothing to undo", "还原了": "Restored", "再点一次，确认清空": "Tap again to clear", "清空了，点“还原到整理前”可以找回": "Cleared. Tap Undo clean-up to get it back", "条码加进来了": "Barcode added", "正在读照片…": "Reading the photo…", "正在准备识别数据…第一次要联网下载，会慢一些": "Preparing recognition data… the first time it downloads and is slower", "照片里没认出字。靠近一点、拍正、别反光，再拍一次。": "No text found in the photo. Move closer, hold it straight, avoid glare and try again.", "网页不能直接读苹果健康，要靠快捷指令转一下：点下面的按钮，它读完把数字交回来。也可以手动填。": "A web page cannot read Apple Health directly; a Shortcut does it instead. Tap the button below and it hands the numbers back. You can also type them in.", "从苹果健康读取今天的数据": "Read today's data from Apple Health", "读完回来，点这里粘贴": "When you are back, tap here to paste", "没自动填上？粘贴": "Not filled in? Paste", "第一次用：怎么设置": "First time: how to set up", "怎么设置": "How to set up", "在 iPhone 上打开这个页面，可以用快捷指令从苹果健康读取。": "Open this page on an iPhone to read from Apple Health with a Shortcut.", "用快捷指令读苹果健康": "Read Apple Health with a Shortcut", "知道了": "Got it", "只用设置一次，大约五分钟。操作的名字以你手机上“快捷指令”App 里显示的为准，不同系统版本叫法可能略有出入。": "You only set this up once; it takes about five minutes. Go by the action names shown in the Shortcuts app on your phone; they can differ slightly between iOS versions.", "打开“快捷指令”App，点右上角的 +，新建一个快捷指令，名字改成 ": "Open the Shortcuts app, tap + at the top right, create a new shortcut and name it ", "（要一字不差）。": " (exactly).", "添加操作“查找健康样本”：类型选“活动能量”，再加一个过滤条件“开始日期 是 今天”。": "Add the action \"Find Health Samples\": set Type to Active Energy and add the filter \"Start Date is today\".", "添加操作“计算统计数据”：对上一步的结果求“总和”。这就是今天的活动能量。": "Add the action \"Calculate Statistics\": take the Sum of the previous result. That is today's active energy.", "把上面两步再做一遍，类型换成“静息能量”。": "Repeat those two steps with Type set to Resting Energy.", "想顺便读体重：再加一个“查找健康样本”，类型选“体重”，按开始日期“最新在前”排序，限制 1 个。体脂率同理。": "To read weight as well: add another \"Find Health Samples\" with Type Weight, sorted by Start Date, latest first, limited to 1. Same for body fat percentage.", "添加操作“词典”，加几项文本：": "Add the action \"Dictionary\" with these text items: ", "，值分别选前面几步的结果。没做的项不用加。": ", each set to the result of the matching step above. Skip the ones you did not build.", "、": ", ", "添加操作“拷贝到剪贴板”，内容选这个词典。": "Add the action \"Copy to Clipboard\" with the dictionary as its content.", "最后添加操作“停止并输出”，输出选这个词典。": "Finally add the action \"Stop and Output\" with the dictionary as its output.", "读完切回来，点“粘贴”": "Switch back when it finishes, then tap Paste", "读不到剪贴板。系统弹出“粘贴”时点允许": "Could not read the clipboard. Tap Allow when iOS asks about pasting", "剪贴板里没有快捷指令带回的数字": "No numbers from the Shortcut in the clipboard", "没有读取：快捷指令被取消了": "Nothing read: the Shortcut was cancelled", "快捷指令没有带回数字。检查它最后一步是不是“停止并输出”词典": "The Shortcut returned no numbers. Check that its last step is \"Stop and Output\" with the dictionary", '图案强度': 'Pattern strength', '颜色': 'Color', '图案': 'Pattern', '跟随颜色': 'Match color', '等高线': 'Contours', '方格': 'Grid', '点阵': 'Dots', '十字标': 'Crosses', '角标': 'Corner marks', '斜线': 'Diagonals', '扫描线': 'Scanlines', '等轴网格': 'Isometric', '蜂窝': 'Hexagons', '波纹': 'Waves', '同心环': 'Rings', '雷达': 'Radar', '轨道': 'Orbits', '星图': 'Star chart', '制图': 'Drafting', '颜色和图案可以随便搭。图案强度拖到最左就是隐藏。这几项只存在这台设备上。': 'Mix any color with any pattern. Drag pattern strength all the way left to hide it. These settings stay on this device.', '面板透明度': 'Panel transparency', '面板不透明度': 'Panel opacity', '保存目标': 'Save targets', '保存密钥': 'Save key', '保存地址': 'Save address', '检查更新': 'Check for updates', '正在更新…': 'Updating…', '同步中…': 'Syncing…', '改好了': 'Updated', '标成已核对': 'Marked as checked', '目标没有变化': 'No change to targets', '存好了，只留在这台设备上': 'Saved on this device only', '同步完成': 'Sync complete', '已保存，正在同步…': 'Saved, syncing…', '再点一次，确认删除': 'Tap again to delete', '备份文件已导出': 'Backup exported', '返回更多': 'Back to More', '跟随系统': 'Follow system', '快捷指令': 'the Shortcut', '手动填写': 'manual entry', '主导航': 'Main navigation', '前一天': 'Previous day', '后一天': 'Next day', '扫条码': 'Scan barcode', '千卡）': 'kcal)', '份': 'serving', '计划': 'plan',
  };
  const PUNCT = { '。': '. ', '，': ', ', '：': ': ', '；': '; ', '（': ' (', '）': ')', '“': '"', '”': '"', '　': '  ', '、': ', ', '？': '?', '！': '!' };
  const keys = Object.keys(EN).filter(k => k.length > 1).sort((a, b) => b.length - a.length), esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const PH = new RegExp(keys.map(esc).join('|'), 'g'), HAS = /[　-〿一-鿿＀-￯]/;
  function tr(s) {
    if (!s || !HAS.test(s)) return s;
    if (!s.trim()) return s.replace(/\u3000/g, ' '); // 只有空白（比如两个按钮之间的全角空格）：以前前后空白各算一遍，每处理一次就翻倍，页面会卡死
    const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0]; let t = s.trim();
    if (EN[t] != null) return lead + EN[t] + tail;
    for (const [re, to] of RULES) t = t.replace(re, to);
    t = t.replace(PH, m => EN[m]).replace(/[。，：；（）“”　、？！]/g, m => PUNCT[m]).replace(/ {3,}/g, '  ').replace(/ +([.,;:)])/g, '$1');
    return lead + t.trim() + tail;
  }
  const SKIP = '.nm,[data-noi18n],script,style,svg text';
  const ATTRS = ['placeholder', 'aria-label', 'title'];
  function walk(root) {
    if (root.nodeType === 3) { if (HAS.test(root.nodeValue) && !root.parentElement?.closest(SKIP)) { const v = tr(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; } return; }
    if (root.nodeType !== 1 || root.closest(SKIP)) return;
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); let n = root;
    while (n) {
      if (n.nodeType === 3) { if (HAS.test(n.nodeValue) && !n.parentElement.closest(SKIP)) { const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } }
      else for (const a of ATTRS) { const v = n.getAttribute(a); if (v && HAS.test(v)) n.setAttribute(a, tr(v)); }
      n = it.nextNode();
    }
  }
  const start = () => {
    document.title = 'Kcal Ledger'; walk(document.body);
    new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') walk(m.target); else for (const n of m.addedNodes) walk(n); } }).observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  return { pref, lang, set, tr };
})();
