// Keep numeric titles out of the text classifier. An amount, year or
// resolution on its own is not a request for a number puzzle.
export function wantsFusion(input) {
  const text = input.normalize('NFKC')
  return /(?<![0-9])2048(?![0-9]|\s*(?:年|元|美元|块钱|px|像素|[x×*]\s*\d|[kmg]b\b))|二千零四十八|二[〇零]四八|(?:数字|数值)合并(?:小?游戏|益智)|合并数字(?:小?游戏|方块)|极光合数/i.test(
    text,
  )
}

export const fusionBrief =
  '原创数字合并游戏，目标 2048，4×4 棋盘，方向键和触屏滑动，同值合并，每步每块只合并一次，计分、最高分、撤销、重开、胜负提示与继续游戏，刷新保留进度'
