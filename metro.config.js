const { getDefaultConfig } = require("expo/metro-config");
const { createProxyMiddleware } = require("http-proxy-middleware");

const config = getDefaultConfig(__dirname);

config.resolver.blockList = [
  /node_modules\/.*\/android/,
  /node_modules\/.*_tmp_\d+/,
];

config.server = {
  enhanceMiddleware: (middleware) => {
    return (req, res, next) => {
      if (req.url && (req.url.startsWith("/api/") || req.url.startsWith("/api"))) {
        return createProxyMiddleware({
          target: "http://localhost:3001",
          changeOrigin: false,
          on: {
            error: (err, req, res) => {
              res.writeHead(502, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "Backend not reachable" }));
            },
          },
        })(req, res, next);
      }
      return middleware(req, res, next);
    };
  },
};

module.exports = config;
