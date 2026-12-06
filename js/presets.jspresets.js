// 食事メニューのプリセット定義
// 数値を変えたいときはこのファイルだけ編集すれば全体に反映されます。
//   k = カロリー(kcal) ／ p = タンパク質(g) ／ f = 脂質(g) ／ c = 炭水化物(g)
// 計量の基準：鶏むね肉と真鯖は加熱前、白米は炊飯後、オートミールは乾燥時の重さ。
//             だしと追加の調味料は含みません。

export const GOAL = { kcal: 1500, protein: 100 };

export const SLOTS = [
  { id: 'breakfast', name: '朝食' },
  { id: 'lunch',     name: '昼食' },
  { id: 'snack',     name: '間食' },
  { id: 'dinner',    name: '夕食' },
  { id: 'night',     name: '寝る前' }
];

export const FOODS = {
  // 主食・炭水化物
  rice:    { n: '白米 100g',                    k: 156, p: 2.5,  f: 0.3,  c: 37.1 },
  rice50:  { n: '白米 50g(小さめのおにぎり)',    k: 78,  p: 1.3,  f: 0.2,  c: 18.6 },
  oat25:   { n: 'オートミール 25g',             k: 88,  p: 3.4,  f: 1.4,  c: 17.3 },
  oat30:   { n: 'オートミール 30g',             k: 103, p: 3.9,  f: 1.7,  c: 20.3 },
  sweet:   { n: 'さつまいも 150g',              k: 195, p: 2,    f: 0.3,  c: 47 },
  genmai:  { n: '玄米おにぎり 90g',             k: 137, p: 2.5,  f: 0.9,  c: 30 },

  // 肉・魚・卵
  momo:    { n: '皮なし鶏もも肉 100g',          k: 133, p: 19.3, f: 5.5,  c: 0 },
  mune:    { n: '皮なし鶏むね肉 100g',          k: 105, p: 23.3, f: 1.9,  c: 0.1 },
  buta:    { n: '豚バラ 40g',                   k: 146, p: 5.8,  f: 13.9, c: 0.1 },
  saba75:  { n: '真鯖の切り身 75g',             k: 158, p: 15.5, f: 12.6, c: 0.2 },
  saba:    { n: 'サバ水煮缶 1缶',               k: 250, p: 30,   f: 15,   c: 0.5 },
  tuna:    { n: 'シーチキン 1缶70g(液汁込み)',   k: 49,  p: 11.6, f: 0.2,  c: 0.1 },
  ebi:     { n: 'むきエビ 3尾(約30g)',          k: 25,  p: 6,    f: 0.1,  c: 0.1 },
  egg:     { n: 'ゆで卵 1個',                   k: 71,  p: 6.1,  f: 5.1,  c: 0.2 },
  tamago:  { n: '卵焼き 卵1個分',               k: 71,  p: 6.2,  f: 5,    c: 0.6 },

  // 大豆
  natto:   { n: '納豆 1パック(たれ込み)',        k: 101, p: 8.3,  f: 5.0,  c: 7.6 },
  tofu1p:  { n: '豆腐 1パック150g',             k: 93,  p: 7.4,  f: 5.6,  c: 3.6 },
  tofu100: { n: '冷奴 100g',                    k: 60,  p: 5,    f: 3.5,  c: 2 },
  tofu150: { n: '冷奴 150g',                    k: 90,  p: 7.5,  f: 5.3,  c: 3 },
  kinu150: { n: '絹豆腐 150g',                  k: 84,  p: 7.9,  f: 5.3,  c: 3 },

  // 野菜・きのこ
  moyashi: { n: 'もやし 50g',                   k: 8,   p: 0.9,  f: 0.1,  c: 1.3 },
  shimeji: { n: 'しめじ 30g',                   k: 8,   p: 0.8,  f: 0.2,  c: 1.4 },
  broc:    { n: 'ブロッコリー 100g',            k: 37,  p: 5,    f: 0.4,  c: 6.6 },
  veg:     { n: '野菜 100g程度',                k: 30,  p: 2,    f: 0.2,  c: 6 },
  miso:    { n: '味噌汁 1杯',                   k: 35,  p: 2,    f: 1,    c: 4 },

  // 果物・乳製品
  kiwi:    { n: 'キウイ 1/2個(約50g)',          k: 25,  p: 0.5,  f: 0.1,  c: 6.7 },
  gf:      { n: 'ピンクグレープフルーツ 1/2個', k: 40,  p: 0.8,  f: 0.1,  c: 10 },
  fruit:   { n: '果物（梨1/6・バナナ1/3等）',   k: 25,  p: 0.3,  f: 0.1,  c: 6.3 },
  nat:     { n: '恵ヨーグルト 約133g',          k: 81,  p: 4.7,  f: 3.7,  c: 7.3 },
  yog:     { n: 'ヨーグルト 約133g',            k: 54,  p: 6.3,  f: 0.3,  c: 6.3 },
  milk:    { n: '牛乳 50ml',                    k: 34,  p: 1.7,  f: 1.9,  c: 2.4 },
  soy:     { n: '無調整豆乳 50ml',              k: 23,  p: 1.8,  f: 1,    c: 1.5 },

  // 油・調味料
  olive:   { n: 'オリーブ油 8g',                k: 72,  p: 0,    f: 8.0,  c: 0 },
  mayo:    { n: 'マヨネーズ 小さじ1(約5g)',     k: 33,  p: 0.1,  f: 3.7,  c: 0.2 },

  // サプリ・その他
  pro:     { n: 'プロテイン粉 30g',             k: 120, p: 21.2, f: 2.0,  c: 4.3 },
  winzone: { n: 'WINZONE 14g',                  k: 55,  p: 10.1, f: 0.5,  c: 2.2 },
  savas:   { n: 'SAVAS ココア 200ml',           k: 103, p: 15.0, f: 0,    c: 10.8 },
  haleoI:  { n: 'HALEO いちご 200ml',           k: 120, p: 20.0, f: 3.0,  c: 3.4 },
  haleoV:  { n: 'HALEO バニラ 200ml',           k: 128, p: 20.0, f: 3.6,  c: 4.0 },
  bcaa:    { n: 'BCAA',                         k: 5,   p: 0,    f: 0,    c: 0 },
  cre:     { n: 'クレアチン 5g',                k: 18,  p: 4.5,  f: 0,    c: 0 },
  choco:   { n: '72%チョコ 10粒(10g)',          k: 58,  p: 0.9,  f: 4.3,  c: 3.5 },
  cookie:  { n: '自作米粉クッキー レシピ1/3量', k: 150, p: 6,    f: 7,    c: 16 },
  lunch:   { n: '職場の昼食',                   k: 550, p: 20,   f: 18,   c: 72 }
};

// 単品リストの並び順
export const FOOD_ORDER = [
  'rice','rice50','oat25','oat30','sweet','genmai',
  'mune','momo','buta','saba75','saba','tuna','ebi','egg','tamago',
  'natto','tofu1p','tofu100','tofu150','kinu150',
  'moyashi','shimeji','broc','veg','miso',
  'kiwi','gf','fruit','nat','yog','milk','soy',
  'olive','mayo',
  'pro','winzone','savas','haleoI','haleoV','bcaa','cre','choco','cookie','lunch'
];

// セットの中身は 'キー' か ['キー', 個数] で書ける
// 例：['rice', 1.5] は 白米100g × 1.5 ＝ 150g

// 1日分まとめて入るセット（朝・昼・夕・寝る前）
export const DAY_SETS = [
  {
    name: 'ジム前日（月・木）',
    slots: {
      breakfast: ['pro', 'oat25', 'nat', 'kiwi', 'egg'],
      lunch:     [['mune', 0.8], 'egg', 'oat30', ['broc', 0.3], 'shimeji', 'olive'],
      dinner:    ['tuna', 'natto', 'rice', 'shimeji'],
      night:     ['pro']
    }
  },
  {
    name: 'ジム当日（火・金）',
    slots: {
      breakfast: ['pro', 'oat25', 'nat', 'kiwi', 'egg'],
      lunch:     [['mune', 0.8], 'egg', 'rice', ['broc', 0.3], 'shimeji', 'olive'],
      snack:     ['rice50'],
      dinner:    ['saba75', 'tofu1p', 'shimeji'],
      night:     ['pro']
    }
  },
  {
    name: 'ジムなし（水・土・日）',
    slots: {
      breakfast: ['pro', 'oat25', 'nat', 'kiwi', 'egg'],
      lunch:     [['mune', 0.8], 'egg', 'oat30', ['broc', 0.3], 'shimeji', 'olive'],
      dinner:    [['mune', 0.8], 'tofu1p', 'shimeji'],
      night:     ['pro']
    }
  }
];

// 区分ごとのセット
export const SETS = [
  { slot: 'breakfast', name: '朝食',                items: ['pro','oat25','nat','kiwi','egg'] },
  { slot: 'lunch',     name: '昼 雑炊（前日・なし）', items: [['mune',0.8],'egg','oat30',['broc',0.3],'shimeji','olive'] },
  { slot: 'lunch',     name: '昼 雑炊（ジム当日）',   items: [['mune',0.8],'egg','rice',['broc',0.3],'shimeji','olive'] },
  { slot: 'snack',     name: '間食 ジム2時間前',     items: ['rice50'] },
  { slot: 'dinner',    name: '夕 ジム前日',          items: ['tuna','natto','rice','shimeji'] },
  { slot: 'dinner',    name: '夕 ジム当日',          items: ['saba75','tofu1p','shimeji'] },
  { slot: 'dinner',    name: '夕 ジムなし',          items: [['mune',0.8],'tofu1p','shimeji'] },
  { slot: 'night',     name: '寝る前 プロテイン',    items: ['pro'] }
];

// 夕食メニュー（空）
// 以前の増量期メニュー①〜⑦はここにありました。使いたくなったら戻せます。
export const DINNERS = [];
