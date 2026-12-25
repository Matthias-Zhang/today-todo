// 未配置服务地址时的引导页（纯本地 HTML）
function buildSetupHtml(currentUrl) {
  const safeUrl = String(currentUrl || '').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>今日待办 - 连接设置</title>
<style>
  body { margin: 0; font-family: -apple-system, "PingFang SC", sans-serif; background: #f3f5fb; color: #171a2b; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
  .card { background: #fff; padding: 32px; border-radius: 20px; width: 360px; box-shadow: 0 12px 32px rgba(30,35,80,.08); }
  h2 { margin: 0 0 8px; font-size: 22px; }
  p { color: #727892; font-size: 13px; line-height: 1.6; }
  input { width: 100%; box-sizing: border-box; height: 44px; border: 1.5px solid #e8eaf4; border-radius: 10px; padding: 0 12px; font-size: 14px; margin: 12px 0; outline: none; }
  button { width: 100%; height: 44px; background: #4f46e5; color: #fff; border: none; border-radius: 10px; font-weight: 600; font-size: 14px; cursor: pointer; }
  #msg { color: #ef4444; font-size: 12px; min-height: 16px; margin: 4px 0; }
</style>
</head>
<body>
  <div class="card">
    <h2>连接云端服务</h2>
    <p>请输入「今日待办」线上服务地址以启用账号登录与多端同步。</p>
    <input id="url" type="url" placeholder="https://your-app.workbuddy.link" value="${safeUrl}" />
    <div id="msg"></div>
    <button id="go">连接并进入</button>
  </div>
  <script>
    document.getElementById('go').addEventListener('click', async () => {
      const val = document.getElementById('url').value.trim();
      if (!/^https:\\/\\//i.test(val)) {
        document.getElementById('msg').textContent = '请输入以 https:// 开头的有效网址';
        return;
      }
      await window.nativeApp.setServerUrl(val.replace(/\\/+$/, ''));
      window.location.href = val.replace(/\\/+$/, '');
    });
  </script>
</body>
</html>`;
}

module.exports = { buildSetupHtml };
