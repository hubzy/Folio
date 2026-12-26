// PM2 部署配置：node server.mjs --port 5288
// 用法：pm2 start ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: 'asset-hub',
      script: 'server.mjs',
      args: '--port 5288',
      cwd: __dirname,
      max_memory_restart: '512M',
      out_file: 'logs/out.log',
      error_file: 'logs/err.log',
      time: true
    }
  ]
};
