# 三种树重绘与事项选择 · 2.3.1

使用内置 image_gen，银杏和海棠为风格参考，第三张图为各树旧版。生成图保留透明通道，网页采用512像素优化PNG。稳定树种ID不变，旧树记录也会显示新图。图片URL已加版本标记以刷新旧缓存。

事项提供学习、运动、休息、阅读、自定义；自定义需要填写1–120字符。事项随会话保存、跨设备恢复，并显示在伙伴状态、足迹和月度森林详情。

文件：web/assets/oak.png、pine.png、sakura.png。原图与旧图：交付目录 plant-art-originals/2.3.1。

## 实际生成提示词

### oak

```
Use case: stylized-concept. Generate one production transparent plant sprite for the same collection as the reference images. Image 1 (ginkgo) and image 2 (crabapple) are STYLE references only. Match their richly detailed botanical storybook gouache, softly textured natural bark, individually readable leaves or flowers, warm muted colors and oval floating mossy grass-and-soil island. NOT flat geometric art, NOT polygonal, NOT a pot. One centered isolated plant, gentle slightly elevated front view, whole tree and island visible with 10% margin, true transparent background, no text, no border, no extra scenery. Subject: a mature oak tree, broad irregular rounded crown of individually painted lobed sage-green oak leaves, sturdy gnarled branching trunk and visible roots. Image 3 is the tree to redesign: keep its species identity, replace its entire flat geometric rendering and plain base to match images 1 and 2.
```

### pine

```
Use case: stylized-concept. Generate one production transparent plant sprite for the same collection as the reference images. Image 1 (ginkgo) and image 2 (crabapple) are STYLE references only. Match their richly detailed botanical storybook gouache, softly textured natural bark, individually readable leaves or flowers, warm muted colors and oval floating mossy grass-and-soil island. NOT flat geometric art, NOT polygonal, NOT a pot. One centered isolated plant, gentle slightly elevated front view, whole tree and island visible with 10% margin, true transparent background, no text, no border, no extra scenery. Subject: a beautiful evergreen pine tree, natural layered spreading branches and textured clusters of deep forest-green needles, visible warm brown bark, organic asymmetrical tapering silhouette. Image 3 is the tree to redesign: keep its species identity, replace its entire flat geometric rendering and plain base to match images 1 and 2.
```

### sakura

```
Use case: stylized-concept. Generate one production transparent plant sprite for the same collection as the reference images. Image 1 (ginkgo) and image 2 (crabapple) are STYLE references only. Match their richly detailed botanical storybook gouache, softly textured natural bark, individually readable leaves or flowers, warm muted colors and oval floating mossy grass-and-soil island. NOT flat geometric art, NOT polygonal, NOT a pot. One centered isolated plant, gentle slightly elevated front view, whole tree and island visible with 10% margin, true transparent background, no text, no border, no extra scenery. Subject: a flowering Japanese cherry tree, spreading organic branches densely covered in delicate pale blush pink five-petal cherry blossoms, warm brown textured trunk, scattered petals on the mossy island. Image 3 is the tree to redesign: keep its species identity, replace its entire flat geometric rendering and plain base to match images 1 and 2.
```
