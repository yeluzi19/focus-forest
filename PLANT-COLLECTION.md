# 植物图鉴 2.2.0

新增银杏、枫树、白桦、桂花、海棠、雏菊、向日葵、绣球、薰衣草，保留橡树、青松和樱花。全部可选，建议时长仅供参考，不限制实际专注时长。

新增独立插画位于 web/assets/<树种ID>.png。植物名称、分类、描述和建议时长以 worker/plants.js 为唯一来源。构建将目录数据嵌入网页和服务端，不依赖外部字体或图片服务。

数据库新增 0002_plant_collection.sql，事务内扩展树种约束并保留所有旧记录。请保留 0000、0001 原样。部署前自动备份；不会替换生产 SQLite 文件。

## 更新阿里云

上传 tongpin-server-2.2.0.zip 到 /root 后运行：

```bash
unzip -n /root/tongpin-server-2.2.0.zip -d /opt
cd /opt/tongpin-forest-2.2.0
bash deploy/upgrade-2.2.0.sh
```

脚本适用于当前已确认的 2.1.0 目录和服务：/opt/tongpin-forest-2.1.0、tongpin-forest、/var/lib/tongpin-forest/forest.sqlite。其他布局会在改动前停止。正式备份在 /var/backups/tongpin-forest，包含身份数据，应保持私密。2.1.0 原目录保留。

如果启动失败，检查 `journalctl -u tongpin-forest -n 50 --no-pager`。不要用旧数据库覆盖新记录。已应用新迁移后不建议直接切回旧网页，因为旧版无法正确显示新植物。

## 本地检查

```bash
npm run build
npm test
node scripts/test-plant-upgrade.mjs
```

浏览器自动化覆盖植物选择、主图切换、实际种植与完成记录、375px 布局。iPhone 和小米真机的触摸、软键盘、安全区仍需真机确认。

## 本轮范围

这次接入种植选择、专注主图、伙伴状态、森林列表、个人历史、偏好同步和导出中的树种名称。按月探索地图仍是之前独立交互预览，未将示例数据放入正式网页。四阶段生长、纪念形态和装饰解锁为后续功能。
