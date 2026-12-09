# 千卡账本 · 数据仓库说明（给 AI 看）

这个仓库是一个饮食记录应用的全部数据。手机上的网页应用通过 GitHub API 读写这里的 JSON 文件。
你（任何 AI 助手）可以直接读写这些文件来查询记录、补全食物的营养数据。应用下次同步时会自动读到你的改动。

用户的要求：**数字必须准确，不能编。** 查不到可靠来源，就不要填，把原因写回 `pending.json` 的 `note`。

## 文件

| 路径 | 内容 | 谁会写 |
|---|---|---|
| `foods.json` | 食物库。每样食物的营养数据 | 应用、AI |
| `pending.json` | 待补全队列。应用扫到查不到的商品就放进来 | 应用放入，AI 清出 |
| `pending/photos/<id>.jpg` | 用户拍的营养成分表照片 | 应用 |
| `log/YYYY-MM-DD.json` | 一天的饮食记录，按餐分组，自带当天合计 | 应用（AI 一般只读） |
| `health/YYYY-MM-DD.json` | 当天消耗（来自 Apple 健康） | 应用 |
| `health/inbox/*.json` | iPhone 快捷指令投进来的原始数据，应用读完即删 | 快捷指令 |
| `dishes.json` | 用户存的常做菜 | 应用 |
| `body.json` | 身体读数（体重、体脂率等），每天一条 | 应用、快捷指令、AI |
| `body/inbox/*.jpg` | 用户传上来的体脂秤 App 截图，等 AI 读 | 应用放入，AI 读完删除 |
| `settings.json` | 每日摄入目标、体重和体脂率的长期目标、喷壶校准值 | 应用、AI（按“更新目标”一节的规则） |

## 食物对象（`foods.json` 的 `foods` 数组里的每一项）

```json
{
  "id": "upc:038000138416",
  "name": "希腊酸奶 原味 脱脂",
  "brand": "某品牌",
  "aliases": ["greek yogurt", "酸奶"],
  "barcode": "038000138416",
  "unit": "g",
  "base": 100,
  "n": { "kcal": 53, "fat": 0, "satFat": 0, "carb": 3.53, "sugar": 2.94, "fiber": 0, "protein": 10, "sodium": 35 },
  "serving": { "size": 170, "label": "3/4 cup (170 g)" },
  "pack": 907,
  "source": "ai:codex",
  "sourceNote": "依据标签照片 pending/photos/abc.jpg",
  "sourceUrl": "",
  "verified": false,
  "updated": "2026-11-28T23:10:00.000Z"
}
```

字段规则：

- `unit` 和 `base` 决定 `n` 的含义。`unit` 为 `"g"` 或 `"ml"` 时 `base` 必须是 `100`，`n` 是**每 100 克或每 100 毫升**的量。只有在包装只写“每份”、又完全不知道一份多重时，才用 `"unit": "份", "base": 1`，此时 `n` 是每份的量。
- `n` 里的单位：`kcal` 千卡；`fat` `satFat` `carb` `sugar` `fiber` `protein` 克；`sodium` **毫克**。`kcal` 和 `fat` 必填，其余尽量填，没有就省略那个键，不要填 0 充数。
- `serving.size` 是包装上一份的克数或毫升数，`pack` 是整包净含量，都用 `unit` 的单位。没有就写 `null`。
- `source`：应用自己写入的值有 `openfoodfacts`、`usda-fdc`、`cn-barcode-api`、`label-manual`。你补全的写 `"ai:<你的名字>"`，例如 `ai:claude`、`ai:codex`、`ai:antigravity`。`sourceNote` 或 `sourceUrl` 写清楚依据。
- `verified` 一律写 `false`。只有用户在手机上和包装核对过才会变成 `true`。
- `updated` 必须改成当前时间（ISO 8601，UTC）。应用合并时靠它判断谁新。
- `id` 不要改。`del: true` 表示已删除，保留不动。
- `n` 为 `null` 的食物就是还没有数据的食物。

## 任务：补全 pending.json

用户说“把 pending 补全”时，对 `pending.json` 的 `items` 里每一项：

1. 读这一项：`foodId`、`name`、`brand`、`barcode`、`note`、`photo`。
2. 按下面的顺序找数据，找到可靠的就停：
   1. `photo` 有值：打开那张图，照着营养成分表抄。这是最可靠的来源。
   2. 有 `barcode`：查 Open Food Facts（`https://world.openfoodfacts.org/api/v2/product/<条码>.json`）和 USDA FoodData Central（Branded，按 GTIN 搜）。应用已经自动查过这两处，通常是没有或不全，你可以再确认一次。
   3. 厂商官网、正规零售商的商品页上的营养成分表。
      - 在美国华人超市买的进口商品：优先找进口商贴的英文营养标签对应的数据（USDA Branded 里按品牌和品名搜），其次才是原产地包装上的营养成分表。两者不一致时以英文标签为准，并在 `sourceNote` 里写明。
      - 国内商品（条码 690 到 699 开头）：中国物品编码中心只有品名和规格，没有营养数据。用户如果提供了商品条码接口的密钥，可以调用；返回的营养数据要确认是“每 100 克/毫升”还是“每份”。
   4. 没有品牌的生鲜和原料：USDA FoodData Central 的 Foundation 或 SR Legacy 条目，注意生熟、带不带皮骨。
      USDA 里没有的中式食材（比如某些豆制品、叶菜），可以用台湾食药署的食品营养成分资料库（政府开放资料，每 100 克）或《中国食物成分表》，在 `sourceNote` 里写明出处和条目名。
3. 换算成每 100 克（或每 100 毫升），保留两位小数：
   - 标签按“每份 X 克”写的：每项 ÷ X × 100。
   - 能量是千焦的（中国标签常见）：÷ 4.184 得千卡。
   - 钠：标签是毫克就直接用；是克就 × 1000；只有“盐”时，钠 = 盐 ÷ 2.5。
   - 中国标签的“每 100 克”就是所需基准，直接抄，不用换算。
4. 在 `foods.json` 里找到 `id` 等于 `foodId` 的那一项，填上 `n`、`unit`、`base`、`serving`、`source`、`sourceNote`、`updated`。名字或品牌是空的，也顺手补上。
5. 从 `pending.json` 的 `items` 里删掉这一项。
6. 找不到可靠数据：**不要估算**。保留这一项，在它的 `note` 后面追加一句原因（比如“官网无营养表，需要标签照片”），并把它的 `updated` 改成当前时间。

全部处理完后提交并推送，提交信息写 `ai: 补全 N 样食物`。应用下次同步时，会把用户之前记下的“待补全”条目自动算上热量。

自检：`kcal` 应当接近 `4×protein + 4×carb + 9×fat`（纤维和糖醇多的食物会偏低一些）。差得离谱说明抄错了行或单位。

## 任务：读体脂秤截图

用户说“读体脂秤截图”时，对 `body/inbox/` 里的每一张图：

1. 打开图片，这是 eufy 体脂秤 App 的截图。读出测量日期和各项数值。日期看图里显示的测量时间；图里没有日期就用文件名开头的日期（`YYYY-MM-DD_HHMMSS.jpg`）。
2. 在 `body.json` 的 `entries` 里找到那一天的条目，没有就新建。填入读到的项，没读到的项不要动、不要猜：

   | 键 | 含义 | 单位 |
   |---|---|---|
   | `weight` | 体重 | **公斤**。截图是磅就 ÷ 2.20462 |
   | `bodyFat` | 体脂率 | % |
   | `muscle` | 肌肉量 | 公斤 |
   | `lean` | 去脂体重 | 公斤 |
   | `bmi` | BMI | |
   | `water` | 水分 | % |
   | `visceral` | 内脏脂肪等级 | |
   | `bone` | 骨量 | 公斤 |
   | `bmr` | 基础代谢 | 千卡 |
   | `protein` | 蛋白质 | % |
   | `bodyAge` | 身体年龄 | 岁 |

3. 把这一条的 `source` 写成 `"ai:<你的名字>"`，`updated` 写成当前时间（ISO 8601，UTC）。
4. 删掉 `body/inbox/` 里这张图。
5. 数字看不清、或者一张图里有两次测量分不清哪次：不要填，保留图片，在回复里告诉用户。

`body.json` 的结构是 `{ "version": 1, "entries": [ … ] }`，条目示例：

```json
{ "date": "2026-11-28", "weight": 70.5, "bodyFat": 20, "muscle": 53, "bmi": 23, "visceral": 7, "source": "ai:codex", "updated": "2026-11-28T13:05:00.000Z" }
```

同一天只留一条。`del: true` 的条目是用户删掉的，保留不动。体重一律存公斤，应用里按用户选的单位显示。

用户的身材对比照只存在他自己的手机里，不在这个仓库。不要向用户要这类照片，也不要把任何照片放进仓库。

## 任务：更新每日目标和长期目标

用户可以让你改目标。应用下次同步时读到 `settings.json` 的变化，会在“今天”页和“身体”页顶部提示“目标被改过”，写明是谁改的、理由是什么。

`settings.json` 里和目标有关的字段：

```json
{
  "version": 1,
  "targets": { "kcal": 2000, "protein": 150, "fat": 60, "carb": null, "carbPerKg": 2 },
  "goals": {
    "weight":  { "start": 75, "startDate": "2026-01-01", "target": 70, "date": "2026-04-01" },
    "bodyFat": { "start": 22, "startDate": "2026-01-01", "target": 18, "date": "2026-05-01" }
  },
  "unit": "kg",
  "sprayG": 0.26,
  "sprayOil": "oil:olive",
  "updated": "2026-11-28T20:40:00.000Z",
  "updatedBy": "ai:codex",
  "note": "用户说这周加了两次力量训练，热量上调 100",
  "history": [
    { "at": "2026-11-28T20:40:00.000Z", "by": "ai:codex", "change": "targets.kcal 2000 → 2100", "note": "用户说这周加了两次力量训练" }
  ]
}
```

- `targets`：每日摄入目标。`kcal` 千卡，`protein` `fat` `carb` 克。某一项不设就写 `null`。
  - 碳水有三种设法：`carb` 是数字＝固定克数；`carb` 为 `null` 时按体重算，`carbPerKg` 是每公斤体重多少克（**没有这个键就按 2 算，这是默认**），体重用当天或之前最近一次 `body.json` 里的读数；`carb` 和 `carbPerKg` 都是 `null`＝不设。
  - 所以 `carb: null` 不一定是“没有碳水目标”。查某天的碳水目标时按上面的规则算，别直接当成没有。
  - 用户说“碳水改成每公斤 X 克”就改 `carbPerKg` 并把 `carb` 设为 `null`；说“碳水固定 X 克”就改 `carb`。
- `goals.weight`：体重目标，`start` 和 `target` 一律是**公斤**（`unit` 只管应用里怎么显示）。`goals.bodyFat`：体脂率目标，单位 %。`startDate` 和 `date` 是 `YYYY-MM-DD`，`date` 必须晚于 `startDate`。不设某个目标就把它写成 `null`。
- `sprayG`、`sprayOil`、`unit` 是用户在手机上设的，不要动。

改的规则：

1. **只在用户明确要求时改。** 要么用户在当次对话里说了改成多少，要么用户明确给过一条调整规则（比如“每两周按均值重算一次”）并且这次调整符合那条规则。不要因为某天吃多了、没运动，就自己把热量目标调低来“补回来”。
2. 只改用户提到的字段，其余字段原样保留。
3. 每次改都要写：`updated`（当前时间，ISO 8601，UTC，必须比文件里原来的新，否则应用不认）、`updatedBy`（`ai:<你的名字>`）、`note`（一句话，写清依据和用户的原话要点）。
4. 在 `history` 末尾追加一条 `{ at, by, change, note }`，`change` 写清从多少改到多少。`history` 只留最近 30 条。
5. 改体重目标或日期后，算一下从现在到目标日每周要变多少。超过当前体重的 1% 时，在回复里明确告诉用户这个速度容易掉肌肉，并建议把日期往后放。应用里也会显示同样的提醒。
6. 提交信息写 `ai: 更新目标（<改了什么>）`。

用户在手机上自己改目标时，应用会把 `updatedBy` 写成 `app`。两边都改了，以 `updated` 较新的为准。

## 任务：查询

- 某天吃了多少：读 `log/YYYY-MM-DD.json` 的 `totals`（`kcal`、`fat`、`carb`、`protein` 等，`pending` 是还没算进去的条数）。
- 某天的赤字：`health/YYYY-MM-DD.json` 的 `active + basal` 减去当天 `totals.kcal`。当天还没过完时，消耗只是截至上次更新的数。
- `active` 和 `basal` 都是 `null`、但有 `observed` 时：应用的消耗栏显示 `observed.active + observed.basal`。只有 `energyWindow` 是 `"day"`（已经过完的日子、查询窗口是整天、两项都有）才算全天消耗，用来算估算赤字、计入身体页“累计”的总消耗；其余只显示，标成“部分”。
- 身体页的“累计”：总消耗＝所有已经过完、有全天消耗的日子加在一起；总赤字＝其中饮食也有记录的日子，每天全天消耗减已记摄入（估算）；只有部分消耗的日子单独列出天数和总数，不算进去。
- 每条记录里的 `n` 是记录当时算好的快照，汇总时直接相加，不用回查食物库。`del: true` 的条目跳过。

## 日志的结构（一般只读）

```json
{
  "version": 1,
  "date": "2026-11-28",
  "totals": { "pending": 0, "kcal": 347.19, "fat": 15.3, "satFat": 5.7, "carb": 30.1, "sugar": 8, "fiber": 7.7, "protein": 26.3, "sodium": 4237 },
  "meals": {
    "breakfast": [ { "id": "…", "foodId": "upc:…", "name": "…", "brand": "…", "amount": 170, "unit": "g", "n": { "kcal": 90.1, "fat": 0 }, "t": "…" } ],
    "lunch": [], "dinner": [], "snack": []
  },
  "updated": "…"
}
```

- `amount` 是吃了多少，单位见 `unit`。`sprays` 是喷壶喷了几下（油的克数 = 下数 × `settings.json` 的 `sprayG`）。`group` 是所属的常做菜名字。
- 如果用户明确要你改某条记录：改完把那一条的 `t` 和文件的 `updated` 设为当前时间；要删就加 `"del": true`，不要直接移除，否则手机上的旧副本会把它合并回来。`totals` 不用手算，应用下次保存会重写。

## 不要做的事

- 不要编造或“大概估一个”营养数据。
- 不要改 `id`，不要重排或批量重写别人的条目。
- 不要往仓库里放令牌、密钥。
- 不要动 `health/inbox/`，那是快捷指令和应用之间的通道。

## 你自己的规则

（可选）在这里写只属于你的约定，比如“我报的肉类重量都是生重”“补录以前的记录时允许估算，但要标 estimated:true 并写明依据”。AI 每次都会读到。
