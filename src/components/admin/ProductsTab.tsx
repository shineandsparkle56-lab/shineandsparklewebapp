import { useState, useRef, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Trash2, Package, ChevronDown, Upload, X, Image,
  Download, Loader2, Minus, Pencil, Search, SlidersHorizontal, ChevronUp, Eye, EyeOff, ImagePlus,
} from "lucide-react";
import JSZip from "jszip";
import { useProducts } from "../../context/ProductsContext";
import { useCategories } from "../../context/CategoriesContext";
import { Product } from "../../data/products";
import type { ProductVariant } from "../../data/products";
import { DraggableImageGrid } from "../ui/DraggableImageGrid";
import { useImageItems } from "../../hooks/useImageItems";
import { useSettings } from "../../hooks/useSettings";
import { useToast } from "../../hooks/useToast";
import { imgUrl } from "../../lib/imgUrl";
import { EditProductModal } from "./EditProductModal";
import { ConfirmModal, Spinner, uploadToStorage } from "./shared";

// ── Price-banner canvas helpers (mirrors PostEditor logic) ────────────────────

const OVERLAY_SIZE   = 1080;
const OVERLAY_BANNER = Math.round(OVERLAY_SIZE * 0.06); // ~65 px
const OVERLAY_FONT   = "Oswald";
const OVERLAY_FONT_URL = "https://fonts.googleapis.com/css2?family=Oswald:wght@700&display=swap";

// Premium serif font for story title and price
const STORY_SERIF     = "Playfair Display";
const STORY_SERIF_URL = "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;900&display=swap";

const _loadedFonts = new Set<string>();
async function _loadFont(family: string, url: string) {
  if (_loadedFonts.has(family)) return;
  if (!document.querySelector(`link[data-font="${family}"]`)) {
    const link = document.createElement("link");
    link.rel = "stylesheet"; link.href = url;
    link.setAttribute("data-font", family);
    document.head.appendChild(link);
  }
  await document.fonts.ready;
  try { await Promise.all(["700", "900"].map((w) => document.fonts.load(`${w} 40px "${family}"`).catch(() => null))); } catch { /**/ }
  _loadedFonts.add(family);
}

function _dominantColor(img: HTMLImageElement, scratch: HTMLCanvasElement) {
  const ctx = scratch.getContext("2d")!;
  const sampleY = Math.floor(img.naturalHeight * 0.75);
  const sampleH = Math.max(1, Math.floor(img.naturalHeight * 0.2));
  ctx.drawImage(img, 0, sampleY, img.naturalWidth, sampleH, 0, 0, OVERLAY_SIZE, 1);
  const data = ctx.getImageData(0, 0, OVERLAY_SIZE, 1).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
}
const _lighten = (c: {r:number;g:number;b:number}, f = 0.72) => ({
  r: Math.round(c.r + (255 - c.r) * f), g: Math.round(c.g + (255 - c.g) * f), b: Math.round(c.b + (255 - c.b) * f),
});
const _darken  = (c: {r:number;g:number;b:number}, f = 0.5) => ({
  r: Math.round(c.r * (1 - f)), g: Math.round(c.g * (1 - f)), b: Math.round(c.b * (1 - f)),
});
const _rgb = (c: {r:number;g:number;b:number}) => `rgb(${c.r},${c.g},${c.b})`;

/** Convert RGB → HSL */
function _toHsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return { h, s, l };
}
/** Convert HSL → RGB */
function _fromHsl(h: number, s: number, l: number) {
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1/6) return p + (q - p) * 6 * t;
    if (t < 1/2) return q;
    if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
    return p;
  };
  if (s === 0) { const v = Math.round(l * 255); return { r: v, g: v, b: v }; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: Math.round(hue2rgb(p, q, h + 1/3) * 255),
    g: Math.round(hue2rgb(p, q, h)       * 255),
    b: Math.round(hue2rgb(p, q, h - 1/3) * 255),
  };
}

/**
 * Extract the PRIMARY product color — samples the center 40% of the image
 * (where the product sits, not the background), finds the most saturated pixel
 * cluster, then boosts saturation to make it vivid for the background gradient.
 */
function _productColor(img: HTMLImageElement, scratch: HTMLCanvasElement): {r:number;g:number;b:number} {
  const ctx   = scratch.getContext("2d")!;
  const iw    = img.naturalWidth, ih = img.naturalHeight;
  // Sample a horizontal strip from the CENTER 40% of the image height
  const sy    = Math.floor(ih * 0.30);
  const sh_px = Math.max(1, Math.floor(ih * 0.40));
  ctx.drawImage(img, 0, sy, iw, sh_px, 0, 0, scratch.width, 1);
  const data  = ctx.getImageData(0, 0, scratch.width, 1).data;

  // Collect all pixels, find the most saturated non-neutral one
  let bestS = -1, bestR = 0, bestG = 0, bestB = 0;
  let sumR = 0, sumG = 0, sumB = 0, n = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i+1], b = data[i+2];
    const { s, l } = _toHsl(r, g, b);
    sumR += r; sumG += g; sumB += b; n++;
    // Prefer saturated pixels that aren't pure white/black
    if (s > bestS && l > 0.1 && l < 0.92) { bestS = s; bestR = r; bestG = g; bestB = b; }
  }

  // If image has very low saturation (white/gray bg product shot), fall back to avg
  const avgR = Math.round(sumR / n), avgG = Math.round(sumG / n), avgB = Math.round(sumB / n);
  const base = bestS > 0.08 ? { r: bestR, g: bestG, b: bestB } : { r: avgR, g: avgG, b: avgB };

  // Boost saturation: push S to at least 0.65, keep lightness in 0.38–0.52 range
  const { h, s, l } = _toHsl(base.r, base.g, base.b);
  const boostedS = Math.max(s, 0.65);
  const boostedL = Math.min(Math.max(l, 0.38), 0.52);
  return _fromHsl(h, boostedS, boostedL);
}

/** Render an image (loaded as HTMLImageElement) with a price banner overlay.
 *  Returns a JPEG data URL at 1080×1080. */
async function renderWithPriceBanner(img: HTMLImageElement, price: number, scratch: HTMLCanvasElement): Promise<string> {
  await _loadFont(OVERLAY_FONT, OVERLAY_FONT_URL);
  const canvas = document.createElement("canvas");
  canvas.width = OVERLAY_SIZE; canvas.height = OVERLAY_SIZE;
  const ctx = canvas.getContext("2d")!;

  // Cover-crop the image to fill the square canvas
  const { naturalWidth: iw, naturalHeight: ih } = img;
  const scale = Math.max(OVERLAY_SIZE / iw, OVERLAY_SIZE / ih);
  const sw = OVERLAY_SIZE / scale, sh = OVERLAY_SIZE / scale;
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, OVERLAY_SIZE, OVERLAY_SIZE);

  // Dynamic colors sampled from the image
  const dom      = _dominantColor(img, scratch);
  const bgColor  = _lighten(dom, 0.72);
  const txtColor = _darken(dom, 0.55);

  // Draw rounded-top banner at the bottom
  const bannerY = OVERLAY_SIZE - OVERLAY_BANNER;
  const rad = 32;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(rad, bannerY); ctx.lineTo(OVERLAY_SIZE - rad, bannerY);
  ctx.quadraticCurveTo(OVERLAY_SIZE, bannerY, OVERLAY_SIZE, bannerY + rad);
  ctx.lineTo(OVERLAY_SIZE, OVERLAY_SIZE); ctx.lineTo(0, OVERLAY_SIZE); ctx.lineTo(0, bannerY + rad);
  ctx.quadraticCurveTo(0, bannerY, rad, bannerY);
  ctx.closePath();
  ctx.shadowColor = "rgba(0,0,0,0.2)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = -6;
  ctx.fillStyle = _rgb(bgColor);
  ctx.fill();
  ctx.restore();

  // Draw "₹{price} ONLY" text centered in the banner
  const family    = `"${OVERLAY_FONT}", "Helvetica Neue", Arial, sans-serif`;
  const centerX   = OVERLAY_SIZE / 2;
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

/**
 * Render a clean product image (1080×1080 square) WITHOUT any price banner.
 * Used when downloadShowPrice setting is OFF.
 */
async function renderCleanImage(img: HTMLImageElement): Promise<string> {
  const SIZE   = OVERLAY_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width  = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, SIZE, SIZE);
  drawCover(ctx, img, 0, 0, SIZE, SIZE);
  return canvas.toDataURL("image/jpeg", 0.95);
}

/** Load a remote image through the server proxy (avoids CORS) and return an HTMLImageElement. */
async function loadImageViaProxy(url: string): Promise<HTMLImageElement> {
  const res = await fetch(`/api/proxy-image?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error(`Proxy fetch failed (${res.status})`);
  const { base64, contentType } = await res.json();
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload  = () => resolve(img);
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src = `data:${contentType};base64,${base64}`;
  });
}

// ── Story image generator (1080 × 1920 — Instagram story / portrait) ─────────
const STORY_W = 1080;
const STORY_H = 1920;

// ── Rounded-rect path helper (reusable) ──────────────────────────────────────
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y,     x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x,     y + h, x,     y + h - r);
  ctx.lineTo(x,     y + r);
  ctx.quadraticCurveTo(x,     y,     x + r, y);
  ctx.closePath();
}

// ── Draw one image cover-cropped into a rect ──────────────────────────────────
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

/**
 * Renders a 1080×1920 Instagram Story PNG for a product.
 *
 * Layout (top → bottom):
 *   0   – 100   Brand header bar  (logo)
 *   100 – 700   Hero image        (first photo, full-width, slight bottom vignette)
 *   700 – 960   Product name + discount badge
 *   960 – 1360  Photo collage     (up to 3 more images in a 1+2 or 3-col grid)
 *   1360– 1700  Pricing zone      (original crossed-out, sale price, "only")
 *   1700– 1920  CTA footer        (Shop Now button + URL)
 */
async function renderStoryImage(
  imgs: HTMLImageElement[],
  product: { name: string; price: number; originalPrice: number; discount: number },
  scratch: HTMLCanvasElement,
): Promise<string> {
  await _loadFont(OVERLAY_FONT, OVERLAY_FONT_URL);
  await _loadFont(STORY_SERIF, STORY_SERIF_URL);

  // ── Fonts ────────────────────────────────────────────────────────────────────
  const FS  = `"${STORY_SERIF}", Georgia, serif`;

  // ── Color palette — brand purple (#9B6FD1) ───────────────────────────────────
  // Background: very light lavender, near-white
  const BG        = { r: 248, g: 244, b: 255 };   // #F8F4FF — lightest purple tint
  // Brand purple shades
  const BRAND     = { r: 155, g: 111, b: 209 };   // #9B6FD1 — primary
  const BRAND_DK  = { r: 109, g: 68,  b: 160 };   // #6D44A0 — darker for text
  const BRAND_DKR = { r: 72,  g: 40,  b: 115 };   // #482873 — deepest, headings
  const BRAND_LT  = { r: 220, g: 205, b: 245 };   // #DCCDF5 — light accent
  const ink       = BRAND_DKR;

  // ── Layout — fixed 1080 × 1920, ALL images strictly 1:1 square ─────────────
  const PAD   = 60;           // side padding
  const GAP   = 14;           // gap between thumbnails
  const R     = 28;           // corner radius
  const CW    = STORY_W - PAD * 2;   // 960px content width

  const extraImgs   = imgs.slice(1, 3);
  const THUMB_COUNT = extraImgs.length;

  // Thumbnail square size: equal columns from CW
  const THUMB_SIZE = THUMB_COUNT > 0
    ? Math.floor((CW - GAP * (THUMB_COUNT - 1)) / THUMB_COUNT)
    : 0;

  // Hero is ALWAYS 1:1 — width = CW, height = CW (= 960px)
  // When thumbs exist, we scale down the hero to fit everything in 1920:
  //   Text+price+btn+url zone needs ~560px
  //   Gaps: top(56) + hero_gap(14) + name_gap(52) = ~122px overhead
  //   Available for images: 1920 - 560 - 122 = 1238px
  //   With 2 thumbs: hero + THUMB_SIZE = 1238 → hero = 1238 - THUMB_SIZE
  //   THUMB_SIZE for 2 cols = (960-14)/2 = 473 → hero = 1238 - 473 = 765
  //   Then hero is drawn at 765×765 (1:1 ✓), thumbs at 473×473 (1:1 ✓)
  const TEXT_ZONE  = 560;     // reserved height for name+price+btn+url+gaps
  const OVERHEAD   = 56 + GAP + 52; // top-pad + image-gap + gap-before-name = 122
  const IMG_BUDGET = STORY_H - TEXT_ZONE - OVERHEAD;  // 1238px for images

  const HERO_SIZE = THUMB_COUNT > 0
    ? Math.min(CW, IMG_BUDGET - (THUMB_COUNT > 0 ? THUMB_SIZE + GAP : 0))
    : Math.min(CW, IMG_BUDGET);  // no thumbs → full budget, capped at CW

  // ── Fixed zone Y positions ────────────────────────────────────────────────────
  const HERO_Y    = 56;
  const HERO_BOT  = HERO_Y + HERO_SIZE;
  const THUMB_Y   = THUMB_COUNT > 0 ? HERO_BOT + GAP : HERO_BOT;
  const THUMB_BOT = THUMB_COUNT > 0 ? THUMB_Y + THUMB_SIZE : HERO_BOT;

  // Text zone — safe gap below last image
  const NAME_Y   = THUMB_BOT + 52;
  const NAME_LH  = 58;
  const NAME_H   = NAME_LH * 2;   // 2 lines reserved

  const PRICE_Y  = NAME_Y + NAME_H + 120;
  const PRICE_H  = 104;

  // ── Canvas — always exactly 1080 × 1920 ──────────────────────────────────────
  const canvas = document.createElement("canvas");
  canvas.width  = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext("2d")!;

  // ── 1. Background — light purple gradient ────────────────────────────────────
  const bgGrad = ctx.createLinearGradient(0, 0, 0, STORY_H);
  bgGrad.addColorStop(0,   `rgb(${BG.r},${BG.g},${BG.b})`);            // near-white lavender top
  bgGrad.addColorStop(0.6, `rgb(242,235,255)`);                          // #F2EBFF mid
  bgGrad.addColorStop(1,   `rgb(${BRAND_LT.r},${BRAND_LT.g},${BRAND_LT.b})`); // light purple bottom
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, STORY_W, STORY_H);

  // Subtle radial bloom from center — premium feel
  const bloom = ctx.createRadialGradient(STORY_W / 2, STORY_H * 0.45, 0, STORY_W / 2, STORY_H * 0.45, STORY_W * 0.8);
  bloom.addColorStop(0,   `rgba(255,255,255,0.55)`);
  bloom.addColorStop(1,   `rgba(155,111,209,0.0)`);
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, STORY_W, STORY_H);

  // ── 2. Hero image — 1:1 square ───────────────────────────────────────────────
  // Center hero horizontally (it may be narrower than CW when thumbs present)
  const HERO_X = PAD + Math.floor((CW - HERO_SIZE) / 2);
  ctx.save();
  roundRect(ctx, HERO_X, HERO_Y, HERO_SIZE, HERO_SIZE, R);
  ctx.clip();
  drawCover(ctx, imgs[0], HERO_X, HERO_Y, HERO_SIZE, HERO_SIZE);
  ctx.restore();

  // ── 3. Thumbnail row — each cell 1:1 square ──────────────────────────────────
  if (THUMB_COUNT > 0) {
    for (let i = 0; i < THUMB_COUNT; i++) {
      const tx = PAD + i * (THUMB_SIZE + GAP);
      ctx.save();
      roundRect(ctx, tx, THUMB_Y, THUMB_SIZE, THUMB_SIZE, R);
      ctx.clip();
      drawCover(ctx, extraImgs[i], tx, THUMB_Y, THUMB_SIZE, THUMB_SIZE);
      ctx.restore();
    }
  }

  // ── 4. Product name — centered, Playfair Display ─────────────────────────────
  ctx.save();
  ctx.font         = `700 52px ${FS}`;
  ctx.textBaseline = "top";
  ctx.textAlign    = "center";
  ctx.fillStyle    = _rgb(BRAND_DKR);
  const maxNameW  = CW;
  const nameWords = product.name.split(" ");
  const nameLines: string[] = [];
  let nameCur = "";
  for (const w of nameWords) {
    const t = nameCur ? `${nameCur} ${w}` : w;
    if (ctx.measureText(t).width > maxNameW && nameCur) {
      nameLines.push(nameCur); nameCur = w;
      if (nameLines.length === 2) { nameCur = ""; break; }
    } else nameCur = t;
  }
  if (nameCur) nameLines.push(nameCur);
  nameLines.slice(0, 2).forEach((l, i) => ctx.fillText(l, STORY_W / 2, NAME_Y + i * NAME_LH));
  ctx.restore();

  // Thin brand accent line under name
  ctx.save();
  const accentY = NAME_Y + nameLines.length * NAME_LH + 10;
  const accentW = 80;
  const accentGrad = ctx.createLinearGradient(STORY_W / 2 - accentW, 0, STORY_W / 2 + accentW, 0);
  accentGrad.addColorStop(0,   `rgba(${BRAND.r},${BRAND.g},${BRAND.b},0)`);
  accentGrad.addColorStop(0.5, `rgba(${BRAND.r},${BRAND.g},${BRAND.b},0.7)`);
  accentGrad.addColorStop(1,   `rgba(${BRAND.r},${BRAND.g},${BRAND.b},0)`);
  ctx.strokeStyle = accentGrad;
  ctx.lineWidth   = 2;
  ctx.beginPath();
  ctx.moveTo(STORY_W / 2 - accentW, accentY);
  ctx.lineTo(STORY_W / 2 + accentW, accentY);
  ctx.stroke();
  ctx.restore();

  // ── 5. Price row — centered, inline ──────────────────────────────────────────
  // Use Oswald for price — bold, clean numerals, better than serif for numbers
  const FP = `"${OVERLAY_FONT}", Arial, sans-serif`;  // Oswald for price

  ctx.save();

  const saleTxt  = `₹${product.price}`;
  const origTxt  = product.originalPrice > product.price ? `₹${product.originalPrice}` : "";
  const priceGap = origTxt ? 28 : 0;

  // Measure at render size
  ctx.font = `700 108px ${FP}`;
  const saleW = ctx.measureText(saleTxt).width;
  ctx.font = `700 56px ${FP}`;
  const origTxtW = origTxt ? ctx.measureText(origTxt).width : 0;

  const totalPriceW = saleW + priceGap + origTxtW;
  const priceStartX = (STORY_W - totalPriceW) / 2;

  // ── Sale price — large Oswald, brand purple ──────────────────────────────────
  ctx.font          = `700 108px ${FP}`;
  ctx.textBaseline  = "alphabetic";
  ctx.textAlign     = "left";
  ctx.fillStyle     = _rgb(BRAND);
  ctx.shadowColor   = `rgba(${BRAND.r},${BRAND.g},${BRAND.b},0.22)`;
  ctx.shadowBlur    = 12;
  ctx.shadowOffsetY = 3;
  ctx.fillText(saleTxt, priceStartX, PRICE_Y);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  // ── Original price — smaller Oswald, muted, with crisp strikethrough ─────────
  if (origTxt) {
    const origX     = priceStartX + saleW + priceGap;
    const origSize  = 56;

    // Measure actual font metrics for precise strikethrough placement
    ctx.font        = `700 ${origSize}px ${FP}`;
    const metrics   = ctx.measureText(origTxt);
    // actualBoundingBoxAscent gives distance from baseline to top of glyph
    const ascent    = metrics.actualBoundingBoxAscent || origSize * 0.72;
    // Strikethrough sits at ~50% of ascent above baseline
    const strikeY   = PRICE_Y - ascent * 0.50;

    // Draw text first
    ctx.fillStyle   = `rgba(${BRAND_DK.r},${BRAND_DK.g},${BRAND_DK.b},0.45)`;
    ctx.fillText(origTxt, origX, PRICE_Y);

    // Crisp horizontal strikethrough — thicker, same color as text, full opacity
    ctx.save();
    ctx.strokeStyle = `rgba(${BRAND_DK.r},${BRAND_DK.g},${BRAND_DK.b},0.55)`;
    ctx.lineWidth   = 3.5;
    ctx.lineCap     = "round";
    ctx.beginPath();
    ctx.moveTo(origX - 2,          strikeY);
    ctx.lineTo(origX + origTxtW + 2, strikeY);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  return canvas.toDataURL("image/png");
}

const MAX_IMAGES = 6;

const EMPTY_FORM = {
  name: "", category: "", price: "", originalPrice: "", description: "",
  stock: "10", shipping_credit: "0", wholesale_price: "0", client_wholesale_price: "0",
  base_variant_label: "", base_variant_color: "",
  hsn_code: "", gst_rate: "",
};
const BATCH_SIZE = 10;

export function ProductsTab({ viewOnly = false }: { viewOnly?: boolean }) {
  const { products, addProduct, deleteProduct, updateStock, updateHidden, loading, error } = useProducts();
  const { categories } = useCategories();
  const toast = useToast();
  const { downloadShowPrice } = useSettings();
  const img = useImageItems(MAX_IMAGES);
  const variantFileRefs = useRef<Record<string, HTMLInputElement | null>>({});
  // 1×1080px scratch canvas for dominant-color sampling during price-banner rendering
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [addFormVariants, setAddFormVariants] = useState<ProductVariant[]>([]);
  const [variantUploading, setVariantUploading] = useState<Record<string, boolean>>({});

  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [filterStock, setFilterStock] = useState<"all" | "in" | "out">("all");
  const [sortBy, setSortBy] = useState<
    "newest" | "oldest" | "sns-asc" | "sns-desc" | "price-asc" | "price-desc" | "stock-asc" | "stock-desc"
  >("newest");

  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [downloadingProductId, setDownloadingProductId] = useState<number | null>(null);
  const [storyProductId, setStoryProductId] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);

  const set = (k: keyof typeof EMPTY_FORM, v: string) =>
    setForm((prev) => ({ ...prev, [k]: v }));

  // Auto-select first category
  const firstCat = categories[0]?.name ?? "";
  const effectiveCategory = form.category || firstCat;

  const filteredProducts = useMemo(() => {
    const filtered = products.filter((p) => {
      const matchSearch = !searchQuery ||
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        `sns-${p.id}` === searchQuery.toLowerCase().trim() ||
        String(p.id) === searchQuery.trim();
      const matchCat = filterCategory === "all" || p.category === filterCategory;
      const totalStk = p.variants?.length
        ? p.stock + (p.variants?.reduce((s, v) => s + v.stock, 0) ?? 0)
        : p.stock;
      const matchStock = filterStock === "all" ||
        (filterStock === "in" ? totalStk > 0 : totalStk === 0);
      return matchSearch && matchCat && matchStock;
    });
    const totalStk = (p: typeof products[number]) =>
      p.variants?.length ? p.stock + (p.variants?.reduce((s, v) => s + v.stock, 0) ?? 0) : p.stock;
    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case "newest":     return new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime();
        case "oldest":     return new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime();
        case "sns-desc":   return b.id - a.id;
        case "sns-asc":    return a.id - b.id;
        case "price-asc":  return a.price - b.price;
        case "price-desc": return b.price - a.price;
        case "stock-asc":  return totalStk(a) - totalStk(b);
        case "stock-desc": return totalStk(b) - totalStk(a);
        default: return 0;
      }
    });
  }, [products, searchQuery, filterCategory, filterStock, sortBy]);

  const visibleProducts = filteredProducts.slice(0, visibleCount);
  const hasMore = visibleCount < filteredProducts.length;

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
    if (e.dataTransfer.files.length) img.add(e.dataTransfer.files);
  }, [img]);

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(form.price), originalPrice = Number(form.originalPrice);
    if (!price || !originalPrice) return;
    setSaving(true); img.setError("");
    let imageUrls: string[] = [];
    if (img.items.length > 0) {
      try {
        img.setUploading(true);
        imageUrls = await Promise.all(img.items.map((it) => uploadToStorage(it.file!, form.name.trim())));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Upload failed.";
        img.setError(msg.toLowerCase().includes("bucket")
          ? 'Storage bucket missing. Go to Supabase → Storage → New bucket → name "product-images" → set Public.'
          : msg);
        img.setUploading(false); setSaving(false); return;
      } finally { img.setUploading(false); }
    }
    if (!imageUrls.length)
      imageUrls = [`https://placehold.co/400x400/F3EEFB/9B6FD1?text=${encodeURIComponent(form.name)}`];
    const discount = Math.max(0, Math.round(((originalPrice - price) / originalPrice) * 100));
    const baseStock = Math.max(0, Number(form.stock) || 0);
    const cleanedVariants: ProductVariant[] = addFormVariants.map((v) => ({
      ...v,
      id: v.id || `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: v.label.trim() || "Variant",
    }));
    try {
      await addProduct({
        name: form.name.trim(), category: effectiveCategory, price, originalPrice, discount,
        image: imageUrls[0], images: imageUrls, description: form.description.trim(),
        stock: baseStock, shipping_credit: Math.max(0, Number(form.shipping_credit) || 0),
        wholesale_price: Math.max(0, Number(form.wholesale_price) || 0),
        client_wholesale_price: Math.max(0, Number(form.client_wholesale_price) || 0),
        variants: cleanedVariants,
        base_variant_label: form.base_variant_label.trim() || undefined,
        base_variant_color: form.base_variant_color.trim() || undefined,
        tags: [],
        sizes: [],
        hsn_code: form.hsn_code.trim() || undefined,
        gst_rate: form.gst_rate.trim() ? parseFloat(form.gst_rate) : undefined,
      });
      setForm({ ...EMPTY_FORM, category: firstCat });
      setAddFormVariants([]); img.clear();
      setShowAddForm(false);
      toast.show("Product saved!");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "Failed to save product.", "error");
    } finally { setSaving(false); }
  };

  const handleDeleteProduct = async () => {
    if (deleteId === null) return;
    setDeleting(true);
    const product = products.find((p) => p.id === deleteId);
    const imageUrls = product?.images?.length ? product.images : product?.image ? [product.image] : [];
    await deleteProduct(deleteId, imageUrls);
    setDeleting(false); setDeleteId(null);
  };

  const handleDownloadProductImages = async (product: Product) => {
    const images = product.images?.length ? product.images : product.image ? [product.image] : [];
    const hasVariants = product.variants?.length > 0;
    if (!images.length && !hasVariants) { toast.show("No images to download.", "error"); return; }
    setDownloadingProductId(product.id);

    // Lazily create the scratch canvas needed for dominant-color sampling
    if (!scratchCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = OVERLAY_SIZE; c.height = 1;
      scratchCanvasRef.current = c;
    }
    const scratch = scratchCanvasRef.current;

    try {
      const zipName = `SNS-${product.id}`;
      const zip     = new JSZip();

      // ── Build list of image batches to process ────────────────────────────
      type Batch = { folderName: string; urls: string[]; price: number };
      const batches: Batch[] = [];

      if (!hasVariants) {
        // No variants — all product images in root folder
        batches.push({ folderName: zipName, urls: images, price: product.price });
      } else {
        // Base variant
        if (images.length) {
          const baseLabel = product.base_variant_label?.trim() || "Default";
          const safeBase  = baseLabel.replace(/[^a-zA-Z0-9-_]/g, "_");
          batches.push({ folderName: `${zipName}/${safeBase}`, urls: images, price: product.price });
        }
        // Named variants
        for (const variant of product.variants) {
          const varImgs = variant.images?.length ? variant.images : images;
          if (!varImgs.length) continue;
          const safeLabel = (variant.label ?? "variant").replace(/[^a-zA-Z0-9-_]/g, "_");
          batches.push({
            folderName: `${zipName}/${safeLabel}`,
            urls:  varImgs,
            price: variant.price ?? product.price,
          });
        }
      }

      if (!batches.length) { toast.show("No images to download.", "error"); return; }

      // ── Process each batch ───────────────────────────────────────────────
      for (const batch of batches) {
        const folder = zip.folder(batch.folderName)!;
        const batchName = batch.folderName.split("/").pop()!;
        await Promise.all(batch.urls.map(async (url, idx) => {
          const imgEl   = await loadImageViaProxy(url);
          const dataUrl = downloadShowPrice
            ? await renderWithPriceBanner(imgEl, batch.price, scratch)
            : await renderCleanImage(imgEl);
          const base64  = dataUrl.split(",")[1];
          folder.file(`${batchName}-${idx + 1}.jpeg`, base64, { base64: true });
        }));
      }

      const blob = await zip.generateAsync({ type: "blob" });
      const link = document.createElement("a");
      link.href  = URL.createObjectURL(blob);
      link.download = `${zipName}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "Download failed.", "error");
    } finally { setDownloadingProductId(null); }
  };

  const handleGenerateStory = async (product: Product) => {
    setStoryProductId(product.id);

    // Lazily create scratch canvas
    if (!scratchCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = OVERLAY_SIZE; c.height = 1;
      scratchCanvasRef.current = c;
    }
    const scratch = scratchCanvasRef.current;

    try {
      const hasVariants = product.variants?.length > 0;

      if (!hasVariants) {
        // ── No variants: single story from product images ───────────────────
        const urls = (product.images?.length ? product.images : product.image ? [product.image] : []).slice(0, 4);
        if (!urls.length) { toast.show("No image available for story.", "error"); return; }
        const imgEls  = await Promise.all(urls.map((u) => loadImageViaProxy(u)));
        const dataUrl = await renderStoryImage(imgEls, product, scratch);
        const link    = document.createElement("a");
        link.href     = dataUrl;
        link.download = `SNS-${product.id}-story.png`;
        link.click();

      } else {
        // ── Has variants: one story per variant, downloaded as ZIP ──────────
        const zip     = new JSZip();
        const folder  = zip.folder(`SNS-${product.id}-stories`)!;

        // Build the list of "slots" to generate — base first, then named variants
        type StorySlot = { label: string; coverUrl: string; extraUrls: string[]; price: number };
        const slots: StorySlot[] = [];

        // ── Base / default variant (uses product.images, product.base_variant_label) ──
        const baseImgs   = product.images?.length ? product.images : product.image ? [product.image] : [];
        const baseCover  = baseImgs[0];
        if (baseCover) {
          slots.push({
            label:     product.base_variant_label?.trim() || "Default",
            coverUrl:  baseCover,
            extraUrls: baseImgs.slice(1, 3),
            price:     product.price,
          });
        }

        // ── Named variants ──────────────────────────────────────────────────
        for (const variant of product.variants) {
          const varImgs  = variant.images?.length ? variant.images : baseImgs;
          const cover    = varImgs[0] ?? baseCover;
          if (!cover) continue;
          slots.push({
            label:     variant.label?.trim() || "Variant",
            coverUrl:  cover,
            extraUrls: [
              varImgs[1] ?? baseImgs[0] ?? "",
              varImgs[2] ?? baseImgs[1] ?? "",
            ].filter(Boolean),
            price: variant.price ?? product.price,
          });
        }

        if (slots.length === 0) { toast.show("No images found for any variant.", "error"); return; }

        // Process sequentially to avoid overloading the proxy
        for (const slot of slots) {
          const storyUrls = [slot.coverUrl, ...slot.extraUrls].slice(0, 3);
          const imgEls    = await Promise.all(storyUrls.map((u) => loadImageViaProxy(u)));
          const variantProduct = {
            ...product,
            price:     slot.price,
            name:      product.name + (slot.label ? ` – ${slot.label}` : ""),
          };
          const dataUrl = await renderStoryImage(imgEls, variantProduct, scratch);
          const base64  = dataUrl.split(",")[1];
          const safeName = slot.label.replace(/[^a-zA-Z0-9-_]/g, "_");
          folder.file(`SNS-${product.id}-${safeName}-story.png`, base64, { base64: true });
        }

        const blob = await zip.generateAsync({ type: "blob" });
        const link = document.createElement("a");
        link.href  = URL.createObjectURL(blob);
        link.download = `SNS-${product.id}-stories.zip`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      }
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "Story generation failed.", "error");
    } finally { setStoryProductId(null); }
  };

  return (
    <>
      {/* ── Add Product ── */}
      {!viewOnly && (
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="w-full px-6 py-4 flex items-center gap-2 hover:bg-gray-50 transition-colors"
        >
          <Plus className="w-5 h-5 text-[#9B6FD1]" />
          <h2 className="font-semibold text-gray-800 flex-1 text-left">Add New Product</h2>
          {showAddForm
            ? <ChevronUp className="w-4 h-4 text-gray-400" />
            : <ChevronDown className="w-4 h-4 text-gray-400" />}
        </button>
        <AnimatePresence initial={false}>
          {showAddForm && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden border-t border-gray-100"
            >
        <form onSubmit={handleAddProduct} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* Name */}
            <div className="sm:col-span-2">
              <label className="label">Product Name</label>
              <input required value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Gold Lotus Ring" className="input" />
            </div>
            {/* Category */}
            <div>
              <label className="label">Category</label>
              <div className="relative">
                <select value={effectiveCategory} onChange={(e) => set("category", e.target.value)} className="input appearance-none pr-8 capitalize">
                  {categories.filter(c => c.parent_id === null).map((parent) => {
                    const children = categories.filter(c => c.parent_id === parent.id);
                    return children.length > 0 ? (
                      <optgroup key={parent.id} label={parent.label}>
                        <option value={parent.name}>{parent.label} (All)</option>
                        {children.map(c => <option key={c.name} value={c.name}>{c.label}</option>)}
                      </optgroup>
                    ) : (
                      <option key={parent.name} value={parent.name} className="capitalize">{parent.label}</option>
                    );
                  })}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
            </div>
            {/* Selling price */}
            <div>
              <label className="label">Selling Price (₹)</label>
              <input required type="number" min="1" value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="799" className="input" />
            </div>
            {/* Original price */}
            <div>
              <label className="label">Original Price (₹)</label>
              <input required type="number" min="1" value={form.originalPrice} onChange={(e) => set("originalPrice", e.target.value)} placeholder="1199" className="input" />
            </div>

            {/* Images */}
            <div className="sm:col-span-2">
              <label className="label">
                <Image className="w-3.5 h-3.5 inline mr-1" />
                Product Images
                <span className="text-gray-400 font-normal normal-case ml-1">(up to {MAX_IMAGES} · first is cover · drag to reorder)</span>
              </label>
              {img.items.length > 0 ? (
                <DraggableImageGrid items={img.items} onReorder={img.setItems} onRemove={img.remove}
                  onAddMore={img.items.length < MAX_IMAGES ? () => img.inputRef.current?.click() : undefined} maxImages={MAX_IMAGES} />
              ) : (
                <div onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)} onDrop={onDrop}
                  onClick={() => img.inputRef.current?.click()}
                  className={`flex flex-col items-center justify-center gap-2 p-8 rounded-xl border-2 border-dashed cursor-pointer transition-all ${dragOver ? "border-[#9B6FD1] bg-[#F3EEFB]" : "border-gray-200 bg-gray-50 hover:border-[#9B6FD1] hover:bg-[#F3EEFB]"}`}>
                  <div className="w-10 h-10 rounded-xl bg-[#9B6FD1]/10 flex items-center justify-center">
                    <Upload className="w-5 h-5 text-[#9B6FD1]" />
                  </div>
                  <p className="text-sm font-medium text-gray-700">Drop images or <span className="text-[#9B6FD1]">browse</span></p>
                  <p className="text-xs text-gray-400">PNG, JPG, WEBP · up to {MAX_IMAGES} images</p>
                </div>
              )}
              <input ref={img.inputRef} type="file" accept="image/*" multiple className="hidden"
                onChange={(e) => { if (e.target.files?.length) img.add(e.target.files); }} />
              {img.error && <p className="text-red-500 text-xs mt-1.5">{img.error}</p>}
              {img.uploading && (
                <p className="text-[#9B6FD1] text-xs mt-1.5 flex items-center gap-1.5">
                  <span className="w-3 h-3 border-2 border-[#9B6FD1] border-t-transparent rounded-full animate-spin inline-block" />
                  Uploading {img.items.length} image{img.items.length > 1 ? "s" : ""}…
                </p>
              )}
            </div>
            {/* Description */}
            <div className="sm:col-span-2">
              <label className="label">Description</label>
              <textarea rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Describe this product…" className="input resize-none" />
            </div>
            {/* Stock — only when no variants */}
            {addFormVariants.length === 0 && (
              <div>
                <label className="label">Stock Quantity</label>
                <input required type="number" min="0" value={form.stock} onChange={(e) => set("stock", e.target.value)} className="input" />
                <p className="text-[11px] text-gray-400 mt-1">Set to 0 to mark as Out of Stock</p>
              </div>
            )}
            <div>
              <label className="label">Shipping Credit (₹)</label>
              <input type="number" min="0" value={form.shipping_credit} onChange={(e) => set("shipping_credit", e.target.value)} className="input" />
              <p className="text-[11px] text-gray-400 mt-1">₹ deducted from shipping per unit in cart</p>
            </div>
            <div>
              <label className="label">Wholesale Price (₹)</label>
              <input type="number" min="0" value={form.wholesale_price}
                onChange={(e) => {
                  set("wholesale_price", e.target.value);
                  const wp = Number(e.target.value) || 0;
                  set("client_wholesale_price", wp > 0 ? String(Math.round(wp * 1.3)) : "0");
                }}
                className="input" />
              <p className="text-[11px] text-gray-400 mt-1">Your cost price — admin only</p>
            </div>
            <div>
              <label className="label">Client Wholesale Price (₹)</label>
              <input type="number" min="0" value={form.client_wholesale_price} onChange={(e) => set("client_wholesale_price", e.target.value)} className="input" />
              <p className="text-[11px] text-gray-400 mt-1">Auto: cost × 1.3 — override if needed</p>
            </div>

            {/* GST fields */}
            <div>
              <label className="label">HSN Code</label>
              <input type="text" value={form.hsn_code} onChange={(e) => set("hsn_code", e.target.value)}
                placeholder="e.g. 7113 (leave blank for default)"
                className="input" />
              <p className="text-[11px] text-gray-400 mt-1">Imitation jewellery: 7117 · Real gold/silver: 7113</p>
            </div>
            <div>
              <label className="label">GST Rate (%)</label>
              <input type="number" min="0" max="28" step="0.5" value={form.gst_rate} onChange={(e) => set("gst_rate", e.target.value)}
                placeholder="Leave blank for business default"
                className="input" />
              <p className="text-[11px] text-gray-400 mt-1">Blank = use billing default (3%)</p>
            </div>

            {/* ── Live margin preview ── */}
            {(() => {
              const price       = Number(form.price)                 || 0;
              const origPrice   = Number(form.originalPrice)         || 0;
              const cost        = Number(form.wholesale_price)       || 0;
              const shipCredit  = Number(form.shipping_credit)       || 0;
              const clientWp    = Number(form.client_wholesale_price)|| 0;
              const discount    = origPrice > price && origPrice > 0
                ? Math.round(((origPrice - price) / origPrice) * 100) : 0;
              // Retail margin: selling price − cost − ship credit (credit is a cost you absorb)
              const retailMargin  = cost > 0 ? price - cost - shipCredit : null;
              const retailPct     = retailMargin !== null && price > 0
                ? Math.round((retailMargin / price) * 100) : null;
              // Wholesale margin: client wholesale price − cost − ship credit
              const wMargin     = cost > 0 && clientWp > 0 ? clientWp - cost - shipCredit : null;
              const wPct        = wMargin !== null && clientWp > 0
                ? Math.round((wMargin / clientWp) * 100) : null;

              if (!price && !cost) return null;
              return (
                <div className="sm:col-span-2 rounded-xl border border-gray-100 bg-gray-50 overflow-hidden">
                  <div className="px-3 py-2 border-b border-gray-100 flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Live Margin Preview</span>
                    {discount > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#F3EEFB] text-[#9B6FD1]">{discount}% off</span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-0 divide-x divide-gray-100">
                    {/* Selling price */}
                    <div className="px-3 py-2.5">
                      <p className="text-[10px] text-gray-400 font-medium uppercase tracking-wide">Sell Price</p>
                      <p className="text-sm font-bold text-gray-800 mt-0.5">{price > 0 ? `₹${price}` : "—"}</p>
                      {origPrice > price && origPrice > 0 && (
                        <p className="text-[10px] text-gray-400 line-through">₹{origPrice}</p>
                      )}
                    </div>
                    {/* Cost */}
                    <div className="px-3 py-2.5">
                      <p className="text-[10px] text-gray-400 font-medium uppercase tracking-wide">Cost</p>
                      <p className="text-sm font-bold text-gray-800 mt-0.5">{cost > 0 ? `₹${cost}` : "—"}</p>
                      {shipCredit > 0 && (
                        <p className="text-[10px] text-amber-500">−Ship Credit ₹{shipCredit}</p>
                      )}
                    </div>
                    {/* Retail margin */}
                    <div className="px-3 py-2.5">
                      <p className="text-[10px] text-gray-400 font-medium uppercase tracking-wide">Retail Margin</p>
                      {retailMargin !== null ? (
                        <>
                          <p className={`text-sm font-bold mt-0.5 ${retailMargin >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                            ₹{retailMargin}
                          </p>
                          <p className={`text-[10px] font-semibold ${retailMargin >= 0 ? "text-emerald-500" : "text-red-400"}`}>
                            {retailPct}%
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-gray-300 mt-0.5">—</p>
                      )}
                    </div>
                    {/* Wholesale margin */}
                    <div className="px-3 py-2.5">
                      <p className="text-[10px] text-gray-400 font-medium uppercase tracking-wide">W-Margin</p>
                      {wMargin !== null ? (
                        <>
                          <p className={`text-sm font-bold mt-0.5 ${wMargin >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                            ₹{wMargin}
                          </p>
                          <p className={`text-[10px] font-semibold ${wMargin >= 0 ? "text-emerald-500" : "text-red-400"}`}>
                            {wPct}%
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-gray-300 mt-0.5">—</p>
                      )}
                    </div>
                  </div>
                  {cost > 0 && (
                    <div className="px-3 py-1.5 bg-gray-50 border-t border-gray-100">
                      <p className="text-[10px] text-gray-400">
                        Retail: ₹{price} − Cost ₹{cost}{shipCredit > 0 ? ` − Ship ₹${shipCredit}` : ""} = <span className={`font-semibold ${(retailMargin ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>₹{retailMargin}</span>
                        {clientWp > 0 && <span className="mx-1.5 text-gray-300">·</span>}
                        {clientWp > 0 && (
                          <span>W: ₹{clientWp} − Cost ₹{cost}{shipCredit > 0 ? ` − Ship ₹${shipCredit}` : ""} = <span className={`font-semibold ${(wMargin ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>₹{wMargin}</span></span>
                        )}
                      </p>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Variants */}
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <label className="label mb-0">Variants <span className="text-gray-400 font-normal normal-case">(colour / design)</span></label>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {addFormVariants.length === 0
                      ? "No variants — single product. Add variants for Gold/Silver etc."
                      : `${addFormVariants.length} variant${addFormVariants.length > 1 ? "s" : ""} · total stock ${addFormVariants.reduce((s, v) => s + v.stock, 0)}`}
                  </p>
                </div>
                <button type="button"
                  onClick={() => setAddFormVariants((prev) => [...prev, { id: `var-${Date.now()}`, label: "", images: [], stock: 0 }])}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#9B6FD1] bg-[#F3EEFB] hover:bg-[#9B6FD1] hover:text-white rounded-xl transition-colors shrink-0">
                  <Plus className="w-3.5 h-3.5" /> Add Variant
                </button>
              </div>

              {addFormVariants.length > 0 && (
                <div className="mb-3 p-3 rounded-xl bg-[#F3EEFB]/60 border border-[#9B6FD1]/20 space-y-3">
                  <div>
                    <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide block mb-1">Default option label</label>
                    <div className="flex items-center gap-2">
                      <div className="relative shrink-0" title="Pick swatch color for default option">
                        <div className="w-9 h-9 rounded-xl border-2 border-gray-200 overflow-hidden flex items-center justify-center cursor-pointer hover:border-[#9B6FD1] transition-colors"
                          style={{ backgroundColor: form.base_variant_color || "#e5e7eb" }}
                          onClick={() => (document.getElementById("base-variant-color-add") as HTMLInputElement)?.click()}>
                          {!form.base_variant_color && <span className="text-[9px] text-gray-400 text-center leading-tight">Color</span>}
                        </div>
                        <input id="base-variant-color-add" type="color" value={form.base_variant_color || "#9B6FD1"}
                          onChange={(e) => set("base_variant_color", e.target.value)}
                          className="absolute inset-0 opacity-0 w-full h-full cursor-pointer" />
                      </div>
                      <input value={form.base_variant_label} onChange={(e) => set("base_variant_label", e.target.value)}
                        placeholder="e.g. Gold, Default, Original" className="input text-sm flex-1" />
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1">Names the option using the main product images. Leave blank to show "Default".</p>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide block mb-1">Default option stock qty</label>
                    <input type="number" min="0" value={form.stock} onChange={(e) => set("stock", e.target.value)} placeholder="0" className="input text-sm" />
                    <p className="text-[11px] text-gray-400 mt-1">Stock for the "{form.base_variant_label || "Default"}" option.</p>
                  </div>
                </div>
              )}

              {addFormVariants.length > 0 && (
                <div className="space-y-3">
                  {addFormVariants.map((v, idx) => (
                    <div key={v.id} className="rounded-2xl border border-gray-100 bg-gray-50 p-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative shrink-0" title="Pick swatch color">
                          <div className="w-10 h-10 rounded-xl border-2 border-gray-200 cursor-pointer hover:border-[#9B6FD1] transition-colors flex items-center justify-center"
                            style={{ backgroundColor: v.color || "#e5e7eb" }}
                            onClick={() => (document.getElementById(`acolor-${v.id}`) as HTMLInputElement)?.click()}>
                            {!v.color && <span className="text-[9px] text-gray-400 text-center leading-tight">Color</span>}
                          </div>
                          <input id={`acolor-${v.id}`} type="color" value={v.color || "#9B6FD1"}
                            onChange={(e) => setAddFormVariants((prev) => prev.map((x, i) => i === idx ? { ...x, color: e.target.value } : x))}
                            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer" />
                        </div>
                        <input value={v.label}
                          onChange={(e) => setAddFormVariants((prev) => prev.map((x, i) => i === idx ? { ...x, label: e.target.value } : x))}
                          placeholder="e.g. Gold, Silver"
                          className="flex-1 min-w-[100px] text-sm px-3 py-2 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/20 focus:border-[#9B6FD1]" />
                        <div className="flex flex-col items-center shrink-0">
                          <span className="text-[10px] text-gray-400 mb-0.5">Stock</span>
                          <input type="number" min="0" value={v.stock}
                            onChange={(e) => setAddFormVariants((prev) => prev.map((x, i) => i === idx ? { ...x, stock: Math.max(0, Number(e.target.value) || 0) } : x))}
                            className="w-16 text-sm px-2 py-2 rounded-xl border border-gray-200 text-center focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/20 focus:border-[#9B6FD1]" />
                        </div>
                        <button type="button" onClick={() => setAddFormVariants((prev) => prev.filter((_, i) => i !== idx))}
                          className="w-8 h-8 flex items-center justify-center rounded-xl text-gray-300 hover:text-red-400 hover:bg-red-50 transition-colors shrink-0">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div>
                        <p className="text-[11px] text-gray-400 mb-1.5">Photos for this variant <span className="text-gray-300">(first = cover · max 4)</span></p>
                        {(v.images?.length ?? 0) > 0 ? (
                          <DraggableImageGrid
                            items={(v.images ?? []).map((url) => ({ id: url, preview: url, file: undefined }))}
                            onReorder={(items) => { const urls = items.map((it) => it.preview); setAddFormVariants((prev) => prev.map((x, i) => i === idx ? { ...x, images: urls } : x)); }}
                            onRemove={(id) => { const urls = (v.images ?? []).filter((url) => url !== id); setAddFormVariants((prev) => prev.map((x, i) => i === idx ? { ...x, images: urls } : x)); }}
                            onAddMore={(v.images?.length ?? 0) < 4 ? () => variantFileRefs.current[v.id]?.click() : undefined}
                            maxImages={4} newBadge={false} tileSize="w-28 h-28" />
                        ) : (
                          <button type="button" onClick={() => variantFileRefs.current[v.id]?.click()}
                            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-gray-200 hover:border-[#9B6FD1] hover:bg-[#F3EEFB]/50 transition-colors text-xs text-gray-400 hover:text-[#9B6FD1]">
                            <Plus className="w-3.5 h-3.5" /> Add photos
                          </button>
                        )}
                        <input type="file" accept="image/*" multiple className="hidden"
                          ref={(el) => { variantFileRefs.current[v.id] = el; }}
                          onChange={async (e) => {
                            const files = e.target.files;
                            if (!files?.length) return;
                            setVariantUploading((prev) => ({ ...prev, [v.id]: true }));
                            try {
                              const newUrls = await Promise.all(Array.from(files).map((f) => uploadToStorage(f, form.name.trim() || "variant")));
                              setAddFormVariants((prev) => prev.map((x) =>
                                x.id === v.id ? { ...x, images: [...(x.images ?? []), ...newUrls].slice(0, 4) } : x
                              ));
                            } catch { /* ignore */ }
                            finally { setVariantUploading((prev) => ({ ...prev, [v.id]: false })); }
                          }} />
                        {variantUploading[v.id] && (
                          <p className="text-[11px] text-[#9B6FD1] mt-1 flex items-center gap-1">
                            <span className="w-3 h-3 border-2 border-[#9B6FD1] border-t-transparent rounded-full animate-spin inline-block" />Uploading…
                          </p>
                        )}
                      </div>
                      {/* Sizes for this variant */}
                      <div>
                        <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide block mb-1">
                          Sizes <span className="text-gray-300 font-normal normal-case">(comma separated e.g. S,M,L or 2.4,2.6,2.8)</span>
                        </label>
                        <input
                          type="text"
                          value={(v.sizes ?? []).join(",")}
                          onChange={(e) => {
                            const sizes = e.target.value ? e.target.value.split(",").map((s) => s.trim()).filter(Boolean) : [];
                            setAddFormVariants((prev) => prev.map((x) => x.id === v.id ? { ...x, sizes } : x));
                          }}
                          placeholder="Leave blank if no sizes"
                          className="w-full text-sm px-3 py-2 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/20 focus:border-[#9B6FD1]"
                        />
                        {(v.sizes ?? []).length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {v.sizes!.map((s) => (
                              <span key={s} className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F3EEFB] text-[#9B6FD1] border border-[#9B6FD1]/20">{s}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="flex justify-end pt-1">
            <button type="submit" disabled={saving}
              className="flex items-center gap-2 px-6 py-2.5 bg-[#9B6FD1] text-white text-sm font-semibold rounded-xl hover:bg-[#8a5fc0] transition-colors disabled:opacity-60">
              {saving ? <><Spinner />{img.uploading ? "Uploading…" : "Saving…"}</> : <><Plus className="w-4 h-4" />Add Product</>}
            </button>
          </div>
        </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      )} {/* end !viewOnly */}

      {/* ── Product List ── */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
          <Package className="w-5 h-5 text-[#9B6FD1]" />
          <h2 className="font-semibold text-gray-800">All Products</h2>
          <span className="ml-auto text-sm text-gray-400">
            {filteredProducts.length !== products.length ? `${filteredProducts.length} of ${products.length}` : `${products.length} total`}
          </span>
        </div>

        {!loading && !error && products.length > 0 && (
          <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input type="text" placeholder="Search products…" value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); setVisibleCount(BATCH_SIZE); }}
                className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/30 focus:border-[#9B6FD1] bg-gray-50" />
              {searchQuery && <button onClick={() => setSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X className="w-3 h-3" /></button>}
            </div>
            <div className="relative">
              <select value={filterCategory} onChange={(e) => { setFilterCategory(e.target.value); setVisibleCount(BATCH_SIZE); }}
                className="appearance-none pl-3 pr-7 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/30 bg-gray-50 capitalize">
                <option value="all">All Categories</option>
                {categories.map((c) => <option key={c.name} value={c.name} className="capitalize">{c.label}</option>)}
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
            </div>
            <div className="flex rounded-xl border border-gray-200 overflow-hidden bg-gray-50 text-xs">
              {([["all", "All"], ["in", "In Stock"], ["out", "Out"]] as const).map(([val, label]) => (
                <button key={val} onClick={() => { setFilterStock(val); setVisibleCount(BATCH_SIZE); }}
                  className={`px-3 py-2 font-medium transition-colors ${filterStock === val ? "bg-[#9B6FD1] text-white" : "text-gray-500 hover:text-gray-700"}`}>{label}</button>
              ))}
            </div>
            {(searchQuery || filterCategory !== "all" || filterStock !== "all") && (
              <button onClick={() => { setSearchQuery(""); setFilterCategory("all"); setFilterStock("all"); setVisibleCount(BATCH_SIZE); }}
                className="flex items-center gap-1 px-3 py-2 text-xs text-red-500 hover:text-red-600 rounded-xl border border-red-200 hover:bg-red-50 transition-colors">
                <X className="w-3 h-3" /> Clear
              </button>
            )}
            <div className="relative ml-auto">
              <select value={sortBy} onChange={(e) => { setSortBy(e.target.value as typeof sortBy); setVisibleCount(BATCH_SIZE); }}
                className="appearance-none pl-3 pr-7 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/30 bg-gray-50 font-medium text-gray-600">
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="sns-desc">SNS# High → Low</option>
                <option value="sns-asc">SNS# Low → High</option>
                <option value="price-desc">Price High → Low</option>
                <option value="price-asc">Price Low → High</option>
                <option value="stock-desc">Stock High → Low</option>
                <option value="stock-asc">Stock Low → High</option>
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-16 text-gray-400 text-sm gap-2"><Spinner />Loading…</div>
        ) : error ? (
          <div className="px-6 py-8 text-center"><p className="text-red-400 text-sm font-medium">Could not load products</p><p className="text-gray-400 text-xs mt-1">{error}</p></div>
        ) : (
          <div className="divide-y divide-gray-50">
            {filteredProducts.length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 gap-2 text-center">
                <SlidersHorizontal className="w-8 h-8 text-gray-200" />
                <p className="text-gray-400 text-sm">{products.length === 0 ? "No products yet. Add one above." : "No products match your filters."}</p>
              </div>
            )}
            {visibleProducts.map((p) => (
              <div key={p.id} className="px-3 py-3 flex flex-col gap-2.5">
                {/* Top row: image + info + actions */}
                <div className="flex items-start gap-3">
                  <img src={imgUrl(p.images?.[0] ?? p.image, "tiny")} alt={p.name}
                    onClick={() => setPreviewImg(imgUrl(p.images?.[0] ?? p.image, "full"))}
                    className="w-16 h-16 rounded-xl object-cover bg-[#F3EEFB] border border-gray-100 cursor-zoom-in hover:opacity-90 transition-opacity shrink-0" />

                  {/* Info block — full width, no truncation */}
                  <div className="flex-1 min-w-0">
                    {/* Name + hidden badge */}
                    <div className="flex items-start gap-1.5 flex-wrap">
                      <p className={`font-semibold text-sm leading-snug ${p.is_hidden ? "text-gray-400" : "text-gray-800"}`}>{p.name}</p>
                      {p.is_hidden && (
                        <span className="flex items-center gap-0.5 text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full shrink-0 mt-0.5">
                          <EyeOff className="w-2.5 h-2.5" />Hidden
                        </span>
                      )}
                    </div>
                    {/* SNS# + category + price + photos — single compact line */}
                    <p className="text-[11px] text-gray-400 capitalize mt-0.5 leading-snug">
                      <span className="font-mono font-semibold text-gray-400 bg-gray-100 px-1 py-0.5 rounded text-[10px] mr-1">SNS-{p.id}</span>
                      {p.category} · ₹{p.price}
                      {p.images?.length > 1 && <span className="text-[#9B6FD1] ml-1">· {p.images.length} photos</span>}
                    </p>
                    {/* Cost / Margin row */}
                    {p.wholesale_price > 0 && (() => {
                      const margin = p.price - p.wholesale_price - (p.shipping_credit ?? 0);
                      const pct = Math.round((margin / p.price) * 100);
                      return (
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-500">Cost ₹{p.wholesale_price}</span>
                          {p.shipping_credit > 0 && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-500">Ship ₹{p.shipping_credit}</span>}
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${margin >= 0 ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-red-500"}`}>₹{margin} ({pct}%)</span>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Action buttons + stock — bottom row, full width */}
                <div className="flex items-center justify-between gap-2">
                  {/* Stock */}
                  <div className="flex items-center gap-1.5 min-w-0">
                    {(() => {
                      const variantStock = (p.variants ?? []).reduce((s, v) => s + v.stock, 0);
                      const totalStk = p.variants?.length ? p.stock + variantStock : p.stock;
                      return (
                        <>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${totalStk === 0 ? "bg-red-100 text-red-600" : "bg-green-100 text-green-700"}`}>
                            {totalStk === 0 ? "OUT" : `${totalStk} in stock`}
                          </span>
                          {!viewOnly && (p.variants?.length ? (
                            <span className="text-[10px] text-gray-400 truncate">{p.stock} base + {variantStock} var</span>
                          ) : (
                            <div className="flex items-center gap-0.5 bg-gray-50 border border-gray-200 rounded-lg px-1.5 py-0.5">
                              <button type="button" onClick={() => updateStock(p.id, p.stock - 1)} disabled={p.stock === 0}
                                className="w-5 h-5 flex items-center justify-center rounded hover:bg-[#F3EEFB] text-gray-400 hover:text-[#9B6FD1] disabled:opacity-30 transition-colors"><Minus className="w-3 h-3" /></button>
                              <span className="text-sm font-semibold text-gray-700 w-7 text-center">{p.stock}</span>
                              <button type="button" onClick={() => updateStock(p.id, p.stock + 1)}
                                className="w-5 h-5 flex items-center justify-center rounded hover:bg-[#F3EEFB] text-gray-400 hover:text-[#9B6FD1] transition-colors"><Plus className="w-3 h-3" /></button>
                            </div>
                          ))}
                        </>
                      );
                    })()}
                  </div>

                  {/* Action buttons — compact, right-aligned */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    {!viewOnly && (
                      <button
                        onClick={async () => { try { await updateHidden(p.id, !p.is_hidden); } catch { toast.show("Failed to update visibility", "error"); } }}
                        className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${p.is_hidden ? "text-amber-400 bg-amber-50 hover:bg-amber-100" : "text-gray-300 hover:text-gray-500 hover:bg-gray-100"}`}
                        title={p.is_hidden ? "Hidden — tap to show" : "Visible — tap to hide"}
                      >
                        {p.is_hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    )}
                    <button
                      onClick={() => handleGenerateStory(p)}
                      disabled={storyProductId === p.id}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-300 hover:text-purple-500 hover:bg-purple-50 transition-colors disabled:opacity-50"
                      title={p.variants?.length > 0 ? `Story ZIP (${p.variants.length + 1} variants)` : "Download story"}
                    >
                      {storyProductId === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                    </button>
                    <button onClick={() => handleDownloadProductImages(p)} disabled={downloadingProductId === p.id}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-300 hover:text-emerald-500 hover:bg-emerald-50 transition-colors disabled:opacity-50" title="Download post images">
                      {downloadingProductId === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    </button>
                    {!viewOnly && (
                      <>
                        <button onClick={() => setEditProduct(p)} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-300 hover:text-[#9B6FD1] hover:bg-[#F3EEFB] transition-colors" title="Edit"><Pencil className="w-4 h-4" /></button>
                        <button onClick={() => setDeleteId(p.id)} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-300 hover:text-red-400 hover:bg-red-50 transition-colors" title="Delete"><Trash2 className="w-4 h-4" /></button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {hasMore && (
              <div className="px-4 py-4 flex items-center justify-between gap-3">
                <span className="text-xs text-gray-400">Showing {visibleProducts.length} of {filteredProducts.length}</span>
                <button onClick={() => setVisibleCount((c) => c + BATCH_SIZE)}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#9B6FD1] bg-[#F3EEFB] hover:bg-[#9B6FD1] hover:text-white rounded-xl transition-colors">
                  <Plus className="w-3.5 h-3.5" />Load {Math.min(BATCH_SIZE, filteredProducts.length - visibleCount)} more
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lightbox */}
      <AnimatePresence>
        {previewImg && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-4"
            onClick={() => setPreviewImg(null)}>
            <motion.img initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.85, opacity: 0 }}
              transition={{ type: "spring", stiffness: 340, damping: 30 }}
              src={previewImg} alt="Product preview"
              className="max-w-full max-h-[90vh] rounded-2xl object-contain shadow-2xl"
              onClick={(e) => e.stopPropagation()} />
            <button onClick={() => setPreviewImg(null)}
              className="absolute top-4 right-4 w-10 h-10 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors">
              <X className="w-5 h-5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <EditProductModal product={editProduct} onClose={() => setEditProduct(null)}
        onSaved={(msg) => toast.show(msg)} onError={(msg) => toast.show(msg, "error")} />

      <ConfirmModal open={deleteId !== null} title="Delete product?"
        body="This will remove it from Supabase and the store."
        onConfirm={handleDeleteProduct} onCancel={() => setDeleteId(null)} loading={deleting} />
    </>
  );
}
