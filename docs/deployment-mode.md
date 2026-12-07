# 网站部署模式

更新时间：2026-12-07

## 当前线上结构

- 域名：`kannao.top`、`www.kannao.top`
- 服务器：阿里云轻量应用服务器（Ubuntu）
- Web 服务：Nginx
- Nginx 网站根目录：`/var/www/brand-portfolio`
- 根路径 `/`：极简“空内容”页（`index.html`）
- 作品集路径：`/zuopin/`，由 Nginx alias 指向 `/var/www/brand-portfolio/portfolio/`
- `portfolio/` 目录保留不移动；旧 `/portfolio/` 地址仍可直接访问，但站内链接已统一改为 `/zuopin/`
- Git 分支：`main`
- GitHub 仓库：`https://github.com/kannao-2378/ether.git`
- 服务器 Git 远程地址：`https://ghfast.top/https://github.com/kannao-2378/ether.git`
- 2026-09-06 检查时线上提交：`8846816`
- 2026-09-06 检查时服务器工作区干净，`HEAD`、`origin/main` 一致。

## Nginx 路由配置

作品集目录保持 `portfolio/` 不移动，通过 alias 暴露为 `/zuopin/`。在站点 server 块中加入：

```nginx
location = /zuopin {
    return 301 /zuopin/;
}

location ^~ /zuopin/ {
    alias /var/www/brand-portfolio/portfolio/;
    index index.html;
}
```

修改后先在服务器检查并重新加载：

```bash
sudo nginx -t
sudo systemctl reload nginx
```

部署时需与代码更新同时完成：如果先上线根路径的新 `index.html` 而 Nginx 还没配置 `/zuopin/`，作品集会暂时 404。

## 发布流程

1. 在本地项目完成修改和验证。
2. 在本地提交并推送到 GitHub 的 `main` 分支。
3. 登录阿里云轻量应用服务器。
4. 更新服务器代码：

   ```bash
   cd /var/www/brand-portfolio
   git pull origin main
   ```

5. 静态 HTML、CSS、JavaScript 和媒体文件更新通常不需要重启 Nginx。
6. 如果修改了 Nginx 配置，先检查再重新加载：

   ```bash
   sudo nginx -t
   sudo systemctl reload nginx
   ```

## 后台功能的部署方向

现阶段继续使用轻量应用服务器即可：

- Nginx 提供静态网页。
- 独立后台服务处理登录、内容保存、图片上传、新闻和股票数据。
- Nginx 将 `/api/` 请求反向代理到后台服务。
- 图片和视频后续可迁移到阿里云 OSS，并通过 CDN 分发。

后台计划采用按模块划分的路径：

- `/kan/admin/`
- `/news/admin/`
- `/stocks/admin/`
- `/zuopin/admin/`
- `/writing/admin/`
- `/apps/admin/`

这些后台可以共用同一套服务端登录会话，但每个后台提供各自所需的编辑功能。

## 安全规则

- 不在 GitHub、HTML、JavaScript或部署脚本中保存密码、AccessKey或Secret。
- 后台密码必须由服务器验证并以安全摘要保存。
- 上传接口和内容保存接口必须要求登录。
- 服务器原则上只执行 `git pull`，不直接修改并推送网站代码。
