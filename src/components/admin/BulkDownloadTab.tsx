/**
 * BulkDownloadTab.tsx
 * Download all product images as a ZIP, organised by category → SNS-id → variant folders.
 *
 * Structure:
 *   ShineAndSparkle_Products.zip
 *   ├── earrings/
 *   │   ├── SNS-25/
 *   │   │   ├── SNS-25-1.jpeg
 *   │   │   └── SNS-25-2.jpeg
 *   │   └── SNS-475/
 *   │       ├── Gold/
 *   │       │   └── SNS-475-Gold-1.jpeg
 *   │       └── Silver/
 *   │           └── SNS-475-Silver-1.jpeg
 *   └── pendants/
 *       └── SNS-249/
 *           └── SNS-249-1.jpeg
 *
 * Filters:
 *   - Hidden: Include / Exclude
 *   - Stock:  All / In stock only / Out of stock only
 *   - Category: All or one specific category
 *   - Price banner: reads existing downloadShowPrice setting
 */

import { useState, useMemo } from "react";
import {
  Download, Loader2, FolderDown, AlertCircle,
  CheckCircle2, Filter,
} from "lucide-react";
import JSZip from "jszip";
import { useProducts } from "../../context/ProductsContext";
import { useCategories } from "../../context/CategoriesContext";
import { useSettings } from "../../hooks/useSettings";
import { useToast } from "../../hooks/useToast";
import type { Product } from "../../data/products";

// ── Re-use canvas helpers from ProductsTab ────────────────────────
const OVERLAY_SIZE   = 1080;
const OVERLAY_BANNER = Math.round(OVERLAY_SIZE * 0.06);
const OVERLAY_FONT   = "Oswald";
const OVERLAY_FONT_URL = "https://fonts.googleapis.com/css2?family=Oswald:wght@700&display=swap";

const _loadedFonts = new Set<string>();
async function _loadFont(family: string, url: string) {
  if (_loadedFonts.has(family)) return;
  const style = document.createElement("style");
  style.textContent = `@import url("${url}");`;
  document.head.appendChild(style);
  await document.fonts.load(`700 16px "${family}"`).catch(() => {});
  _loadedFonts.add(family);
}

function _rgb(c: { r: number; g: number; b: number }) {
  return `rgb(${c.r},${c.g},${c.b})`;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number, dy: number, dw: number, dh: number,
) {
  const { naturalWidth: iw, naturalHeight: ih } = img;
  const scale = Math.max(dw / iw, dh / ih);
  const sw = dw / scale, sh = dh / scale;
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, dx, dy, dw, dh);
}

async function renderWithPriceBanner(
  img: HTMLImageElement,
  price: number,
  scratch: HTMLCanvasElement,
): Promise<string> {
  await _loadFont(OVERLAY_FONT, OVERLAY_FONT_URL);
  const SIZE     = OVERLAY_SIZE;
  const canvas   = document.createElement("canvas");
  canvas.width   = SIZE; canvas.height = SIZE;
  const ctx      = canvas.getContext("2d")!;

  // Sample dominant color from bottom strip
  const sampleCtx = scratch.getContext("2d")!;
  sampleCtx.drawImage(img,
    0, img.naturalHeight - 1, img.naturalWidth, 1,
    0, 0, 1, 1
  );
  const [pr, pg, pb] = sampleCtx.getImageData(0, 0, 1, 1).data;
  const lum  = 0.299 * pr + 0.587 * pg + 0.114 * pb;
  const dark = lum < 160;
  const bgColor  = dark ? { r: 240, g: 230, b: 255 } : { r: 90, g: 50, b: 150 };
  const txtColor = dark ? { r: 80, g: 40, b: 130 } : { r: 240, g: 230, b: 255 };

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, SIZE, SIZE);
  drawCover(ctx, img, 0, 0, SIZE, SIZE);

  const bannerY = SIZE - OVERLAY_BANNER;
  ctx.beginPath();
  ctx.moveTo(0, bannerY + 12);
  ctx.quadraticCurveTo(0, bannerY, 12, bannerY);
  ctx.lineTo(SIZE - 12, bannerY);
  ctx.quadraticCurveTo(SIZE, bannerY, SIZE, bannerY + 12);
  ctx.lineTo(SIZE, SIZE); ctx.lineTo(0, SIZE); ctx.closePath();
  ctx.shadowColor = "rgba(0,0,0,0.2)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = -6;
  ctx.fillStyle = _rgb(bgColor); ctx.fill(); ctx.restore?.();

  const family    = `"${OVERLAY_FONT}", "Helvetica Neue", Arial, sans-serif`;
  const centerX   = SIZE / 2;
  const centerY   = bannerY + OVERLAY_BANNER / 2 + 4;
  const priceText = `₹${price}`;
  const onlyText  = " ONLY";
  const priceSize = Math.round(OVERLAY_BANNER * 0.70);
  const onlySize  = Math.round(OVERLAY_BANNER * 0.40);

  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.font = `700 ${priceSize}px ${family}`;
  const priceW = ctx.measureText(priceText).width;
  ctx.font = `700 ${onlySize}px ${family}`;
  const onlyW  = ctx.measureText(onlyText).width;
  const startX = centerX - (priceW + onlyW) / 2;
  ctx.font = `700 ${priceSize}px ${family}`; ctx.fillStyle = _rgb(txtColor);
  ctx.fillText(priceText, startX, centerY);
  ctx.font = `700 ${onlySize}px ${family}`; ctx.fillStyle = _rgb(txtColor);
  ctx.fillText(onlyText, startX + priceW, centerY + Math.round(priceSize * 0.14));

  return canvas.toDataURL("image/jpeg", 0.95);
}

async function renderCleanImage(img: HTMLImageElement): Promise<string> {
  const SIZE   = OVERLAY_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, SIZE, SIZE);
  drawCover(ctx, img, 0, 0, SIZE, SIZE);
  return canvas.toDataURL("image/jpeg", 0.95);
}

async function loadImageViaProxy(url: string): Promise<HTMLImageElement> {
  const res = await fetch(`/api/proxy-image?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error(`Proxy fetch failed (${res.status})`);
  const { base64, contentType } = await res.json();
  return new Promise((resolve, reject) => {
    const imgEl = new window.Image();
    imgEl.onload  = () => resolve(imgEl);
    imgEl.onerror = () => reject(new Error("Image decode failed"));
    imgEl.src = `data:${contentType};base64,${base64}`;
  });
}

// ── Helpers ───────────────────────────────────────────────────────
function totalStock(p: Product): number {
  if (!p.variants?.length) return p.stock;
  return p.stock + p.variants.reduce((s, v) => s + v.stock, 0);
}

function safeLabel(label: string): string {
  return label.replace(/[^a-zA-Z0-9-_]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "") || "Default";
}

// ── Filters ───────────────────────────────────────────────────────
type StockFilter   = "all" | "in_stock" | "out_stock";
type HiddenFilter  = "exclude" | "include" | "only";

// ── Component ─────────────────────────────────────────────────────
export function BulkDownloadTab() {
  const { products } = useProducts();
  const { categories } = useCategories();
  const { downloadShowPrice } = useSettings();
  const toast = useToast();

  const [stockFilter,  setStockFilter]  = useState<StockFilter>("all");
  const [hiddenFilter, setHiddenFilter] = useState<HiddenFilter>("exclude");
  const [catFilter,    setCatFilter]    = useState("all");
  const [downloading,  setDownloading]  = useState(false);
  const [progress,     setProgress]     = useState({ done: 0, total: 0 });

  // ── Filtered product list ────────────────────────────────────
  const filtered = useMemo(() => {
    return products.filter((p) => {
      // Hidden filter
      if (hiddenFilter === "exclude" &&  p.is_hidden) return false;
      if (hiddenFilter === "only"    && !p.is_hidden) return false;

      // Stock filter
      const stock = totalStock(p);
      if (stockFilter === "in_stock"  && stock === 0) return false;
      if (stockFilter === "out_stock" && stock  >  0) return false;

      // Category filter
      if (catFilter !== "all" && p.category !== catFilter) return false;

      return true;
    });
  }, [products, stockFilter, hiddenFilter, catFilter]);

  // Count products per category for display
  const catCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of filtered) {
      map[p.category] = (map[p.category] ?? 0) + 1;
    }
    return map;
  }, [filtered]);

  // ── Download ─────────────────────────────────────────────────
  const handleDownload = async () => {
    if (!filtered.length) {
      toast.show("No products match the selected filters.", "error");
      return;
    }

    setDownloading(true);
    setProgress({ done: 0, total: filtered.length });

    // Scratch canvas for dominant-color sampling
    const scratch = document.createElement("canvas");
    scratch.width = OVERLAY_SIZE; scratch.height = 1;

    try {
      const zip = new JSZip();

      for (let pi = 0; pi < filtered.length; pi++) {
        const product = filtered[pi];
        setProgress({ done: pi, total: filtered.length });

        const catFolder  = zip.folder(product.category)!;
        const cost       = product.wholesale_price ?? 0;
        const snsFolderName = cost > 0 ? `SNS-${product.id}_cost${cost}` : `SNS-${product.id}`;
        const snsFolder  = catFolder.folder(snsFolderName)!;
        const baseImages = product.images?.length ? product.images : product.image ? [product.image] : [];
        const hasVariants = (product.variants?.length ?? 0) > 0;

        const renderImg = async (url: string, price: number) => {
          const imgEl = await loadImageViaProxy(url);
          return downloadShowPrice
            ? renderWithPriceBanner(imgEl, price, scratch)
            : renderCleanImage(imgEl);
        };

        if (!hasVariants) {
          // ── No variants — images directly in SNS-id/ ──────────
          await Promise.all(baseImages.map(async (url, idx) => {
            const dataUrl = await renderImg(url, product.price);
            const base64  = dataUrl.split(",")[1];
            snsFolder.file(`SNS-${product.id}-${idx + 1}.jpeg`, base64, { base64: true });
          }));
        } else {
          // ── Has variants — create subfolder per variant ───────
          // Base variant (uses product.images)
          if (baseImages.length) {
            const baseLabel  = safeLabel(product.base_variant_label?.trim() || "Default");
            const baseFolder = snsFolder.folder(baseLabel)!;
            await Promise.all(baseImages.map(async (url, idx) => {
              const dataUrl = await renderImg(url, product.price);
              const base64  = dataUrl.split(",")[1];
              baseFolder.file(`SNS-${product.id}-${baseLabel}-${idx + 1}.jpeg`, base64, { base64: true });
            }));
          }

          // Named variants
          for (const variant of product.variants) {
            const varImages = variant.images?.length ? variant.images : baseImages;
            if (!varImages.length) continue;
            const varLabel  = safeLabel(variant.label || "Variant");
            const varFolder = snsFolder.folder(varLabel)!;
            const varPrice  = variant.price ?? product.price;
            await Promise.all(varImages.map(async (url, idx) => {
              const dataUrl = await renderImg(url, varPrice);
              const base64  = dataUrl.split(",")[1];
              varFolder.file(`SNS-${product.id}-${varLabel}-${idx + 1}.jpeg`, base64, { base64: true });
            }));
          }
        }
      }

      setProgress({ done: filtered.length, total: filtered.length });

      const catLabel = catFilter === "all" ? "All" : catFilter;
      const blob = await zip.generateAsync({ type: "blob" });
      const link = document.createElement("a");
      link.href     = URL.createObjectURL(blob);
      link.download = `SNS_${catLabel}_Products.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);

      toast.show(`Downloaded ${filtered.length} products!`);
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "Download failed.", "error");
    } finally {
      setDownloading(false);
      setProgress({ done: 0, total: 0 });
    }
  };

  // ── Filter pill helper ────────────────────────────────────────
  const Pill = ({
    active, onClick, children,
  }: { active: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
        active
          ? "bg-[#9B6FD1] border-[#9B6FD1] text-white"
          : "bg-white border-gray-200 text-gray-500 hover:border-[#9B6FD1]/50"
      }`}
    >
      {children}
    </button>
  );

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  // ── Render ────────────────────────────────────────────────────
  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#9B6FD1]/10 flex items-center justify-center">
          <FolderDown className="w-5 h-5 text-[#9B6FD1]" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Bulk Image Download</h2>
          <p className="text-xs text-gray-400">
            Download all product images as a ZIP — organised by category → SNS-id → variant
          </p>
        </div>
      </div>

      {/* Folder structure preview */}
      <div className="bg-gray-50 rounded-2xl border border-gray-100 px-4 py-3">
        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">ZIP Structure</p>
        <pre className="text-[11px] text-gray-500 leading-relaxed font-mono">{`SNS_Products.zip
├── earrings/
│   ├── SNS-25_cost15/
│   │   ├── SNS-25-1.jpeg
│   │   └── SNS-25-2.jpeg
│   └── SNS-475_cost18/   ← has variants
│       ├── Gold/
│       │   └── SNS-475-Gold-1.jpeg
│       └── Silver/
│           └── SNS-475-Silver-1.jpeg
└── pendants/
    └── SNS-249_cost65/
        └── SNS-249-1.jpeg`}</pre>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-5 py-4 space-y-4">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-[#9B6FD1]" />
          <span className="text-sm font-semibold text-gray-800">Filters</span>
        </div>

        {/* Hidden filter */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Hidden Products</p>
          <div className="flex flex-wrap gap-2">
            <Pill active={hiddenFilter === "exclude"} onClick={() => setHiddenFilter("exclude")}>
              Exclude hidden
            </Pill>
            <Pill active={hiddenFilter === "include"} onClick={() => setHiddenFilter("include")}>
              Include hidden
            </Pill>
            <Pill active={hiddenFilter === "only"} onClick={() => setHiddenFilter("only")}>
              Hidden only
            </Pill>
          </div>
        </div>

        {/* Stock filter */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Stock Status</p>
          <div className="flex flex-wrap gap-2">
            <Pill active={stockFilter === "all"} onClick={() => setStockFilter("all")}>
              All products
            </Pill>
            <Pill active={stockFilter === "in_stock"} onClick={() => setStockFilter("in_stock")}>
              In stock only
            </Pill>
            <Pill active={stockFilter === "out_stock"} onClick={() => setStockFilter("out_stock")}>
              Out of stock only
            </Pill>
          </div>
        </div>

        {/* Category filter */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Category</p>
          <div className="flex flex-wrap gap-2">
            <Pill active={catFilter === "all"} onClick={() => setCatFilter("all")}>
              All categories ({filtered.length})
            </Pill>
            {categories.filter((c) => !c.parent_id).map((cat) => {
              const count = catFilter === "all"
                ? Object.entries(catCounts)
                    .filter(([k]) => k === cat.name || categories.some((c) => c.parent_id === cat.id && c.name === k))
                    .reduce((s, [, v]) => s + v, 0)
                : catCounts[cat.name] ?? 0;
              return (
                <Pill key={cat.id} active={catFilter === cat.name} onClick={() => setCatFilter(cat.name)}>
                  {cat.label} ({count})
                </Pill>
              );
            })}
          </div>
        </div>
      </div>

      {/* Summary + Download button */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-5 py-4 space-y-4">

        {/* Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Products",    value: filtered.length },
            { label: "With variants", value: filtered.filter((p) => p.variants?.length > 0).length },
            { label: "Total images",  value: filtered.reduce((s, p) => {
              if (!p.variants?.length) return s + (p.images?.length || 1);
              const baseImgs = p.images?.length || 1;
              const varImgs  = p.variants.reduce((vs, v) => vs + (v.images?.length || baseImgs), 0);
              return s + baseImgs + varImgs;
            }, 0) },
            { label: "Price banner",  value: downloadShowPrice ? "ON" : "OFF" },
          ].map(({ label, value }) => (
            <div key={label} className="bg-gray-50 rounded-xl px-3 py-2.5">
              <p className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">{label}</p>
              <p className="text-lg font-bold text-gray-800 mt-0.5">{value}</p>
            </div>
          ))}
        </div>

        {/* Price banner note */}
        {!downloadShowPrice && (
          <div className="flex items-center gap-2 text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            Price banner is OFF. Images will download without price. Change in Settings → "Product Image Download — Price Tag".
          </div>
        )}

        {/* Progress bar */}
        {downloading && progress.total > 0 && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-gray-500">
              <span>Processing {progress.done} of {progress.total} products…</span>
              <span className="font-semibold text-[#9B6FD1]">{pct}%</span>
            </div>
            <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
              <div
                className="bg-[#9B6FD1] h-2 rounded-full transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {/* Download button */}
        <button
          onClick={handleDownload}
          disabled={downloading || filtered.length === 0}
          className="w-full flex items-center justify-center gap-2.5 py-3.5 bg-[#9B6FD1] hover:bg-[#8558c5] text-white font-semibold text-sm rounded-xl transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {downloading ? (
            <><Loader2 className="w-5 h-5 animate-spin" /> Generating ZIP… {pct > 0 ? `(${pct}%)` : ""}</>
          ) : filtered.length === 0 ? (
            <><AlertCircle className="w-5 h-5" /> No products match filters</>
          ) : (
            <><Download className="w-5 h-5" /> Download {filtered.length} Products as ZIP</>
          )}
        </button>

        {downloading && (
          <p className="text-[10px] text-gray-400 text-center">
            Large downloads may take a few minutes. Please keep this tab open.
          </p>
        )}
      </div>

    </div>
  );
}
