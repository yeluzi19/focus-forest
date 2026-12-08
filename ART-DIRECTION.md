# 树种美术设计与生成记录

执行工具：内置 image_gen。新资产按植物分别生成，透明背景。原始图保存在交付目录 plant-art-originals，网页使用最长边512像素的优化PNG。2.3.1 已重绘橡树、青松和樱花，使全部12种植物保持相近的手绘质感；前后三种树的原图保存在 plant-art-originals/2.3.1。完整重绘提示词见 ART-REFRESH-2.3.1.md。

统一方向：植物可识别的轮廓、温暖自然配色、轻微俯视的正面视角、小块椭圆浮岛、柔和手绘纸感；小屏选择区与专注主图共用一套图。银杏用扇叶，枫树用掌状红叶，白桦用白干黑斑，桂花用绿叶碎金，海棠用粉白小花，花卉以成丛轮廓区分。

每张图的完整公共提示词模板如下，Subject 按后表替换：

```
Use case: stylized-concept. Asset type: production transparent plant sprite for a warm calming focus forest web app. Subject: {Subject}. One centered isolated plant on a small oval floating grassy soil island. Gentle slightly elevated front view, botanical storybook game illustration, simplified chunky organic shapes, subtle paper grain, muted sage and warm natural colors, clean readable silhouette at 80px, no outlines, no text, no labels, no watermark, no other objects. Entire plant and oval island fit with 12% transparent margin on all sides. True transparent background. Coordinate consistent proportions across a collectible plant family.
```

| 文件ID | Subject |
|---|---|
| ginkgo | ginkgo tree with fan-shaped golden yellow leaves |
| maple | maple tree with distinct lobed orange-red leaves |
| birch | slender white birch tree, white bark with black dashes, airy light green leaves |
| osmanthus | osmanthus tree, compact glossy green crown dotted with tiny gold flower clusters |
| crabapple | crabapple tree with delicate pale pink and white blossoms |
| daisy | a small clump of white daisies with yellow centers |
| sunflower | a clump of three tall sunflowers, golden petals, brown centers |
| hydrangea | a rounded hydrangea shrub with dusty blue and lilac flower clusters |
| lavender | a clump of lavender with slender purple flower spikes |

Emil Design Engineering 用于减少无用动画、提供即时按压反馈和稳定选中状态；mobile-native 用于触摸按钮、可读输入和手机布局。植物本身由图像生成技能绘制。
