# Clutter Collection Playable

《杂物收集》竖屏试玩广告。项目以已有的 Cocos 游戏工程为基础，直接进入原第 1 关「我的书房」。玩家点击房间里的杂物，收齐 25 件物品、完成 5 张订单。非目标物品先放入暂存篮，通关或失败后都能重玩。

## Playable 改造

- 复用原关卡、棋盘、遮挡判定、飞入动画和结算界面。
- 跳过首页和选关，去掉试玩流程中的体力、激励广告和存档。
- 按单关裁剪关卡配置、资源和预制体，将 Web 构建封装为单文件 HTML 和竖屏试玩 ZIP。

## 本地运行

需要 **Cocos Creator 3.8.3**。打包和校验使用 **Node.js 24**。

1. 克隆仓库，用 Cocos Creator 打开仓库根目录。
2. 在编辑器中打开 `assets/main.scene`，点击预览即可试玩。
3. 如需生成独立试玩，使用 Cocos Creator 构建 **Web Mobile**，输出到 `build/web-mobile`。随后在仓库根目录运行下面两条命令。

   ```sh
   npm run pack
   npm run validate
   ```

打开 `build/playable/index.html` 即可在浏览器试玩。压缩包位于 `build/playable/playable-douyin.zip`。

## 验证结果

在全新 GitHub 克隆上完成了构建与打包。竖屏浏览器验证覆盖点选、通关、暂存篮满和重玩。测试构建的 ZIP 约 **1.63 MiB**。当前版本可独立试玩，正式小游戏跳转与巨量引擎审核待接入。
