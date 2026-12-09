// Preserve the existing assets-only documentation Worker and custom domain.
export default {
  worker: {
    name: "zudo-stl-fix-doc",
    compatibilityDate: "2026-10-01",
    domains: ["zudo-stl-fix.zudolab.dev"],
    workersDev: false,
    previewUrls: false,
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "404-page",
    },
  },
};
