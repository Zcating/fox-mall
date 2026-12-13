import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fox-mall/vendor/index.css";
import App from "@fox-mall/vendor";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
