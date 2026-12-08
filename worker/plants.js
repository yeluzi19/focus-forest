// Stable IDs are persisted in SQLite and device preferences. Never rename an ID.
export default [
  { id: 'oak', name: '晴空橡树', group: '绿意乔木', note: '宽阔树冠，陪伴深度投入', minutes: '60–120' },
  { id: 'pine', name: '山间青松', group: '常青林', note: '四季常青，安静而坚定', minutes: '25–60' },
  { id: 'sakura', name: '晚风樱花', group: '花开有时', note: '把值得记住的时刻种成花', minutes: '25–60' },
  { id: 'ginkgo', name: '金叶银杏', group: '绿意乔木', note: '扇形金叶，收藏认真生活的光', minutes: '40–90' },
  { id: 'maple', name: '秋日枫树', group: '绿意乔木', note: '橙红掌叶，给努力一点暖意', minutes: '40–90' },
  { id: 'birch', name: '晨光白桦', group: '绿意乔木', note: '白色树干，轻盈明亮的绿叶', minutes: '25–50' },
  { id: 'osmanthus', name: '暖香桂花', group: '花开有时', note: '细碎金花，藏在浓绿叶间', minutes: '25–60' },
  { id: 'crabapple', name: '春信海棠', group: '花开有时', note: '粉白小花，为日常留一点温柔', minutes: '25–60' },
  { id: 'daisy', name: '晴野雏菊', group: '花间小憩', note: '白瓣黄蕊，小小专注也会开花', minutes: '10–25' },
  { id: 'sunflower', name: '向阳花束', group: '花间小憩', note: '迎着阳光，完成眼前的小目标', minutes: '25–40' },
  { id: 'hydrangea', name: '蓝调绣球', group: '花间小憩', note: '蓝紫花团，把心情慢慢理顺', minutes: '30–50' },
  { id: 'lavender', name: '暮色薰衣草', group: '花间小憩', note: '细长紫穗，留一段安静的时间', minutes: '10–30' },
];

/** @type {[number, string][]} */
const treesByDuration = [
  [90, 'oak'],
  [60, 'ginkgo'],
  [55, 'osmanthus'],
  [50, 'crabapple'],
  [45, 'maple'],
  [40, 'sakura'],
  [35, 'birch'],
  [30, 'hydrangea'],
  [25, 'pine'],
  [20, 'sunflower'],
  [15, 'lavender'],
];

/** @param {number} minutes */
export function treeForMinutes(minutes) {
  return treesByDuration.find(([minimum]) => minutes >= minimum)?.[1] ?? 'daisy';
}
