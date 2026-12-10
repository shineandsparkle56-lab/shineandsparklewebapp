import { useState, useRef, useEffect } from "react";
import { useLocation } from "wouter";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { Product, variantCover } from "../data/products";
import { Button } from "./ui/button";
import { useCart } from "../context/CartContext";
import { imgUrl } from "../lib/imgUrl";

interface ProductCardProps {
  product: Product;
  index: number;
  view?: "grid" | "list";
}

export function ProductCard({ product, index, view = "grid" }: ProductCardProps) {
  const [, navigate] = useLocation();
  const { addToCart, updateQuantity, cart, setIsCartOpen } = useCart();
  const [imgIndex, setImgIndex] = useState(0);
  const [stockMsg, setStockMsg] = useState(false);
  const stockMsgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Variant selection state ───────────────────────────────────
  const hasVariants = (product.variants?.length ?? 0) > 0;

  // allVariants: base first, then real variants
  const allVariants = hasVariants ? [
    {
      id: "__base",
      label: product.base_variant_label || "Default",
      images: product.images?.length ? product.images : [product.image],
      stock: product.stock,
      color: product.base_variant_color,
      price: undefined as number | undefined,
    },
    ...(product.variants ?? []),
  ] : [];

  // Start on the first variant that actually has stock (skip 0-stock base)
  const firstInStockId = allVariants.find((v) => v.stock > 0)?.id ?? "__base";
  const [selectedVariantId, setSelectedVariantId] = useState<string>(firstInStockId);
  const selectedVariant = allVariants.find((v) => v.id === selectedVariantId);

  // Active images — use selected variant's images, fall back to base
  const baseImages = (product.images?.length ? product.images : [product.image]).map((u) => imgUrl(u, "full"));
  const images = (selectedVariant && selectedVariant.id !== "__base" && selectedVariant.images?.length)
    ? selectedVariant.images.map((u) => imgUrl(u, "full"))
    : baseImages;

  // Active stock / out-of-stock check
  const activeStock = selectedVariant ? selectedVariant.stock : product.stock;
  const totalStock = hasVariants
    ? product.stock + (product.variants?.reduce((s, v) => s + v.stock, 0) ?? 0)
    : product.stock;
  const outOfStock = hasVariants ? activeStock === 0 : product.stock === 0;

  const isNew = !!product.created_at && (Date.now() - new Date(product.created_at).getTime()) < 3 * 24 * 60 * 60 * 1000;

  // Selecting a variant swaps the image immediately
  const selectVariant = (id: string, e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    setSelectedVariantId(id);
    setImgIndex(0);
  };

  // Add to Cart — use selected variant directly, no modal needed
  const handleAddToCart = () => {
    const varId = selectedVariantId === "__base" ? undefined : selectedVariantId;
    // If sizes exist but none selected, open detail page instead
    if (hasSizes && !selectedSize) { navigate(`/product/${product.id}`); return; }
    const added = addToCart(product, varId, selectedSize);
    if (!added) {
      setStockMsg(true);
      if (stockMsgTimer.current) clearTimeout(stockMsgTimer.current);
      stockMsgTimer.current = setTimeout(() => setStockMsg(false), 2500);
    }
  };

  const handleBuyNow = () => {
    const varId = selectedVariantId === "__base" ? undefined : selectedVariantId;
    if (hasSizes && !selectedSize) { navigate(`/product/${product.id}`); return; }
    addToCart(product, varId, selectedSize);
    setIsCartOpen(true);
  };

  // How many of this product+variant are currently in the cart
  const cartQty = (() => {
    const varId = selectedVariantId === "__base" ? undefined : selectedVariantId;
    const key = varId ? `${product.id}__${varId}` : String(product.id);
    return cart.find((i) => i.itemType !== "combo" && (
      varId ? `${i.product.id}__${i.variantId}` === key : String(i.product.id) === key && !i.variantId
    ))?.quantity ?? 0;
  })();

  // ── Size state — per variant ──────────────────────────────────
  const availableSizes: string[] = (() => {
    if (selectedVariant && selectedVariant.id !== "__base" && selectedVariant.sizes?.length)
      return selectedVariant.sizes;
    return product.sizes ?? [];
  })();
  const hasSizes = availableSizes.length > 0;
  const [selectedSize, setSelectedSize] = useState<string | undefined>(
    availableSizes.length === 1 ? availableSizes[0] : undefined
  );

  // Reset size when variant changes
  useEffect(() => {
    setSelectedSize(availableSizes.length === 1 ? availableSizes[0] : undefined);
  }, [selectedVariantId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Swipe state (list view) ──────────────────────────────────
  const dragStartX = useRef<number | null>(null);
  const dragStartY = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const isDragging = useRef(false);

  // ── Pinch-zoom state (list view) — Instagram style ───────────
  const [pinchZoom, setPinchZoom] = useState(1);
  const [pinchOrigin, setPinchOrigin] = useState({ x: 0, y: 0 }); // initial midpoint (screen)
  const [pinchPan, setPinchPan] = useState({ x: 0, y: 0 });       // live translate (px)
  const [pinchRect, setPinchRect] = useState<DOMRect | null>(null);
  const isPinching = pinchZoom > 1;
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartMid = useRef({ x: 0, y: 0 });  // midpoint when pinch began
  const imgContainerRef = useRef<HTMLDivElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  const getDist = (t: React.TouchList) =>
    Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  const getMid = (t: React.TouchList) => ({
    x: (t[0].clientX + t[1].clientX) / 2,
    y: (t[0].clientY + t[1].clientY) / 2,
  });

  // ── Arrow buttons ────────────────────────────────────────────
  const prevImg = (e: React.MouseEvent) => {
    e.stopPropagation();
    setImgIndex((i) => (i - 1 + images.length) % images.length);
  };
  const nextImg = (e: React.MouseEvent) => {
    e.stopPropagation();
    setImgIndex((i) => (i + 1) % images.length);
  };

  // ── Touch handlers ───────────────────────────────────────────
  const onTouchStart = (e: React.TouchEvent, containerRef?: React.RefObject<HTMLDivElement | null>) => {
    if (e.touches.length === 2) {
      const dist = getDist(e.touches);
      const mid = getMid(e.touches);
      pinchStartDist.current = dist;
      pinchStartMid.current = mid;
      setPinchOrigin(mid);
      setPinchPan({ x: 0, y: 0 });
      const ref = containerRef ?? imgContainerRef;
      if (ref.current) {
        setPinchRect(ref.current.getBoundingClientRect());
      }
      dragStartX.current = null;
      return;
    }
    dragStartX.current = e.touches[0].clientX;
    dragStartY.current = e.touches[0].clientY;
    isDragging.current = false;
    setDragOffset(0);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDist.current !== null) {
      const dist = getDist(e.touches);
      const mid = getMid(e.touches);
      const scale = Math.max(1, Math.min(3, dist / pinchStartDist.current));
      // Pan = how far the midpoint has moved since pinch started
      const pan = {
        x: mid.x - pinchStartMid.current.x,
        y: mid.y - pinchStartMid.current.y,
      };
      setPinchZoom(scale);
      setPinchPan(pan);
      e.preventDefault();
      return;
    }
    if (pinchZoom > 1) return;
    if (dragStartX.current === null || dragStartY.current === null) return;
    const dx = e.touches[0].clientX - dragStartX.current;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (!isDragging.current) {
      if (Math.abs(dx) < Math.abs(dy)) return;
      isDragging.current = true;
    }
    const atStart = imgIndex === 0 && dx > 0;
    const atEnd = imgIndex === images.length - 1 && dx < 0;
    setDragOffset(atStart || atEnd ? dx * 0.25 : dx);
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (pinchStartDist.current !== null) {
      pinchStartDist.current = null;
      setPinchZoom(1);
      setPinchPan({ x: 0, y: 0 });
      setPinchRect(null);
      return;
    }

    // Swipe commit
    if (!isDragging.current) {
      dragStartX.current = null;
      return;
    }
    const THRESHOLD = 50;
    if (dragOffset < -THRESHOLD && imgIndex < images.length - 1) {
      setImgIndex((i) => i + 1);
    } else if (dragOffset > THRESHOLD && imgIndex > 0) {
      setImgIndex((i) => i - 1);
    }
    setDragOffset(0);
    setTimeout(() => { isDragging.current = false; }, 0);
    dragStartX.current = null;
  };

  // Shared opacity-stack for grid view
  function ImageStack({ contain = false }: { contain?: boolean }) {
    return (
      <>
        {images.map((src, i) => (
          <img
            key={src}
            src={src}
            alt={`${product.name} ${i + 1}`}
            className={`absolute inset-0 w-full h-full transition-opacity duration-200 ${
              contain ? "object-contain object-center" : "object-cover object-center"
            } ${i === imgIndex ? "opacity-100" : "opacity-0"} ${outOfStock ? "brightness-75" : ""}`}
          />
        ))}
      </>
    );
  }

  // ── LIST VIEW ────────────────────────────────────────────────
  if (view === "list") {
    const stripStyle: React.CSSProperties = {
      transform: `translateX(calc(${-(imgIndex * 100)}% + ${dragOffset}px))`,
      transition: dragOffset !== 0 ? "none" : "transform 0.3s cubic-bezier(0.25, 1, 0.5, 1)",
      willChange: "transform",
    };

    return (
      <>
        <div
          className="group flex flex-col bg-white rounded-2xl overflow-hidden shadow-sm hover:shadow-lg transition-all duration-300 border border-gray-100"
          data-testid={`card-product-${product.id}`}
        >
          {/* Image carousel */}
          <div
            ref={imgContainerRef}
            className="relative aspect-square overflow-hidden bg-gray-50 select-none"
            style={{ touchAction: "pan-y" }}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
          >
            {/* Sliding strip */}
            <div
              className="absolute inset-0 flex"
              style={stripStyle}
              onClick={() => { if (!isDragging.current) navigate(`/product/${product.id}`); }}
              role="button"
              aria-label={`View details for ${product.name}`}
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter") navigate(`/product/${product.id}`); }}
            >
              {images.map((src, i) => (
                <div key={src} className="relative flex-shrink-0 w-full h-full">
                  <img
                    src={src}
                    alt={`${product.name} ${i + 1}`}
                    draggable={false}
                    className={`absolute inset-0 w-full h-full object-contain object-center ${outOfStock ? "brightness-75" : ""}`}
                  />
                </div>
              ))}
            </div>

            {/* Arrows — desktop only */}
            {images.length > 1 && (
              <>
                <button onClick={prevImg} className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 items-center justify-center rounded-full bg-white/80 shadow hover:bg-white transition-colors" aria-label="Previous image">
                  <ChevronLeft className="w-4 h-4 text-gray-700" />
                </button>
                <button onClick={nextImg} className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 items-center justify-center rounded-full bg-white/80 shadow hover:bg-white transition-colors" aria-label="Next image">
                  <ChevronRight className="w-4 h-4 text-gray-700" />
                </button>
                <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 flex gap-1">
                  {images.map((_, i) => (
                    <button key={i} onClick={(e) => { e.stopPropagation(); setImgIndex(i); }}
                      className={`rounded-full transition-all duration-200 ${i === imgIndex ? "w-4 h-1.5 bg-[#9B6FD1]" : "w-1.5 h-1.5 bg-white/70 hover:bg-white"}`}
                      aria-label={`Image ${i + 1}`}
                    />
                  ))}
                </div>
              </>
            )}

            {product.discount > 0 && !outOfStock && (
              <div className="absolute top-3 left-3 z-10 bg-[#9B6FD1] text-white text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider shadow pointer-events-none">{product.discount}% OFF</div>
            )}
            {isNew && !outOfStock && (
              <div className="absolute top-3 right-3 z-10 bg-emerald-500 text-white text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider shadow pointer-events-none">New</div>
            )}
            {outOfStock && (
              <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                <span className="bg-black/70 text-white text-xs font-bold px-3 py-1.5 rounded-full uppercase tracking-wider">Out of Stock</span>
              </div>
            )}
          </div>

          <div className="p-4 flex flex-col gap-3">
            <div>
              <h3 className="font-serif text-gray-900 text-base leading-snug">{product.name}</h3>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-lg font-bold text-gray-900">₹{product.price}</span>
                {product.originalPrice > product.price && <span className="text-sm text-gray-400 line-through">₹{product.originalPrice}</span>}
              </div>
              {/* Variant color swatches */}
              {hasVariants && (() => {
                const inStockVariants = allVariants.filter((v) => v.stock > 0);
                return (
                  <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                    {inStockVariants.slice(0, 6).map((v) => (
                      <button key={v.id}
                        onClick={(e) => selectVariant(v.id, e)}
                        className={`w-5 h-5 rounded-full border-2 shrink-0 transition-all ${
                          v.id === selectedVariantId
                            ? "border-[#9B6FD1] scale-110"
                            : "border-gray-300 hover:border-[#9B6FD1]/60"
                        }`}
                        style={{ backgroundColor: v.color || "#e5e7eb" }}
                        aria-label={v.label}
                        title={v.label}
                      />
                    ))}
                    {inStockVariants.length > 6 && (
                      <span className="text-[10px] text-gray-400">+{inStockVariants.length - 6}</span>
                    )}
                  </div>
                );
              })()}
              {/* Size pills — interactive */}
              {hasSizes && (
                <div className="flex flex-wrap gap-1.5 mt-2" onClick={(e) => e.stopPropagation()}>
                  {availableSizes.map((s) => (
                    <button
                      key={s}
                      onClick={(e) => { e.stopPropagation(); setSelectedSize(selectedSize === s ? undefined : s); }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                        selectedSize === s
                          ? "bg-[#9B6FD1] border-[#9B6FD1] text-white"
                          : "bg-white border-gray-200 text-gray-600 hover:border-[#9B6FD1]/60"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="border-[#9B6FD1] text-[#9B6FD1] hover:bg-[#9B6FD1]/5 rounded-full text-sm disabled:opacity-40" onClick={handleAddToCart} disabled={outOfStock} data-testid={`btn-add-to-cart-${product.id}`}>
                {hasSizes && !selectedSize ? "Select Size" : "Add to Cart"}
              </Button>
              <Button className="bg-[#9B6FD1] hover:bg-[#8a5fc0] text-white rounded-full text-sm shadow-md disabled:opacity-40" onClick={handleBuyNow} disabled={outOfStock} data-testid={`btn-buy-now-${product.id}`}>Buy Now</Button>
            </div>
            {stockMsg && (
              <p className="text-xs text-amber-600 font-medium text-center mt-1">
                Only {activeStock} {selectedVariant?.label ? `(${selectedVariant.label})` : ""} in stock
              </p>
            )}
          </div>
        </div>

        {/* ── Instagram-style pinch zoom overlay ──────────────────
            Renders as a fixed element above everything while pinching.
            Positioned and sized to match the card image exactly,
            then scaled from the pinch midpoint — same visual as Instagram.
        ── */}
        {isPinching && pinchRect && (
          <div
            className="fixed inset-0 z-[9999] pointer-events-none"
            style={{ background: "rgba(0,0,0,0.35)" }}
          >
            <div
              style={{
                position: "absolute",
                left: pinchRect.left,
                top: pinchRect.top,
                width: pinchRect.width,
                height: pinchRect.height,
                // Scale from the initial pinch midpoint, then translate by how
                // far the midpoint has moved — this makes the image follow fingers
                transformOrigin: `${pinchOrigin.x - pinchRect.left}px ${pinchOrigin.y - pinchRect.top}px`,
                transform: `translate(${pinchPan.x}px, ${pinchPan.y}px) scale(${pinchZoom})`,
                overflow: "hidden",
                willChange: "transform",
              }}
            >
              <img
                src={images[imgIndex]}
                alt={product.name}
                style={{ width: "100%", height: "100%", objectFit: "contain", objectPosition: "center", display: "block" }}
              />
            </div>
          </div>
        )}

      </>
    );
  }

  // ── GRID VIEW ────────────────────────────────────────────────
  return (
    <>
      {/* Mobile */}
      <div className="flex flex-col sm:hidden bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-100" data-testid={`card-product-${product.id}`}>
        <div
          ref={gridContainerRef}
          className="relative w-full aspect-square overflow-hidden bg-gray-50 select-none"
          style={{ touchAction: "pan-y" }}
          onTouchStart={(e) => onTouchStart(e, gridContainerRef)}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          {/* Sliding strip */}
          <div
            className="absolute inset-0 flex"
            style={{
              transform: `translateX(calc(${-(imgIndex * 100)}% + ${dragOffset}px))`,
              transition: dragOffset !== 0 ? "none" : "transform 0.3s cubic-bezier(0.25, 1, 0.5, 1)",
              willChange: "transform",
            }}
            onClick={() => { if (!isDragging.current) navigate(`/product/${product.id}`); }}
            role="button"
            aria-label={`View details for ${product.name}`}
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter") navigate(`/product/${product.id}`); }}
          >
            {images.map((src, i) => (
              <div key={src} className="relative flex-shrink-0 w-full h-full">
                <img
                  src={src}
                  alt={`${product.name} ${i + 1}`}
                  draggable={false}
                  className={`absolute inset-0 w-full h-full object-cover object-center ${outOfStock ? "brightness-75" : ""}`}
                />
              </div>
            ))}
          </div>

          {/* Dots */}
          {images.length > 1 && (
            <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 z-20 flex gap-1">
              {images.map((_, i) => (
                <button key={i} onClick={(e) => { e.stopPropagation(); setImgIndex(i); }}
                  className={`rounded-full transition-all duration-200 ${i === imgIndex ? "w-3 h-1 bg-[#9B6FD1]" : "w-1 h-1 bg-white/70"}`}
                  aria-label={`Image ${i + 1}`}
                />
              ))}
            </div>
          )}

          {product.discount > 0 && !outOfStock && (
            <div className="absolute top-2 left-2 z-10 bg-[#9B6FD1] text-white text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider pointer-events-none">{product.discount}% OFF</div>
          )}
          {isNew && !outOfStock && (
            <div className="absolute top-2 right-2 z-10 bg-emerald-500 text-white text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider pointer-events-none">New</div>
          )}
          {outOfStock && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
              <span className="bg-black/70 text-white text-[9px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider">Out of Stock</span>
            </div>
          )}
        </div>

        <div className="p-2.5 flex flex-col flex-1 gap-2">
          <div className="flex-1">
            <p className="text-xs font-serif text-gray-900 leading-snug line-clamp-2">{product.name}</p>
            {product.sizes && product.sizes.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {product.sizes.map((s) => (
                  <span key={s} className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200">
                    {s}
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-sm font-bold text-gray-900">₹{product.price}</span>
              {product.originalPrice > product.price && <span className="text-[10px] text-gray-400 line-through">₹{product.originalPrice}</span>}
            </div>
            {/* Variant pills — mobile grid */}
            {hasVariants && (
              <div className="flex items-center gap-1 mt-1 flex-wrap">
                {allVariants.filter((v) => v.stock > 0).slice(0, 5).map((v) => (
                  <button key={v.id} onClick={(e) => selectVariant(v.id, e)}
                    className={`w-5 h-5 rounded-full border-2 shrink-0 transition-all ${
                      v.id === selectedVariantId
                        ? "border-[#9B6FD1] scale-110"
                        : "border-gray-300 hover:border-[#9B6FD1]/60"
                    }`}
                    style={{ backgroundColor: v.color || "#e5e7eb" }}
                    aria-label={v.label}
                    title={v.label}
                  />
                ))}
                {allVariants.filter((v) => v.stock > 0).length > 5 && (
                  <span className="text-[9px] text-gray-400">+{allVariants.filter((v) => v.stock > 0).length - 5}</span>
                )}
              </div>
            )}
          </div>
          <div className="mt-auto">
            {cartQty > 0 ? (
              <div className="flex items-center justify-between bg-[#F3EEFB] rounded-xl px-2 py-1">
                <button
                  onClick={(e) => { e.stopPropagation(); const varId = selectedVariantId === "__base" ? undefined : selectedVariantId; updateQuantity(product.id, -1, varId); }}
                  className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white text-[#9B6FD1] transition-colors"
                  aria-label="Remove one"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-sm font-bold text-[#9B6FD1] min-w-[20px] text-center">{cartQty}</span>
                <button
                  onClick={(e) => { e.stopPropagation(); handleAddToCart(); }}
                  disabled={cartQty >= activeStock}
                  className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white text-[#9B6FD1] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  aria-label="Add one more"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button onClick={handleAddToCart} disabled={outOfStock}
                className="w-full py-1.5 rounded-xl text-xs font-semibold border-2 border-[#9B6FD1] text-[#9B6FD1] hover:bg-[#9B6FD1] hover:text-white transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
                data-testid={`btn-add-to-cart-${product.id}`}>
                {outOfStock ? "Out of Stock" : "+ Add to Cart"}
              </button>
            )}
          </div>
          {stockMsg && (
            <p className="text-[10px] text-amber-600 font-medium text-center leading-tight">
              Only {activeStock} {selectedVariant?.label ? `(${selectedVariant.label})` : ""} in stock
            </p>
          )}
        </div>
      </div>

      {/* Pinch-zoom overlay for mobile grid */}
      {isPinching && pinchRect && (
        <div
          className="fixed inset-0 z-[9999] pointer-events-none"
          style={{ background: "rgba(0,0,0,0.35)" }}
        >
          <div
            style={{
              position: "absolute",
              left: pinchRect.left,
              top: pinchRect.top,
              width: pinchRect.width,
              height: pinchRect.height,
              transformOrigin: `${pinchOrigin.x - pinchRect.left}px ${pinchOrigin.y - pinchRect.top}px`,
              transform: `translate(${pinchPan.x}px, ${pinchPan.y}px) scale(${pinchZoom})`,
              overflow: "hidden",
              willChange: "transform",
            }}
          >
            <img
              src={images[imgIndex]}
              alt={product.name}
              style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center", display: "block" }}
            />
          </div>
        </div>
      )}

      {/* Desktop */}
      <div className="hidden sm:flex flex-col h-full group bg-white rounded-2xl overflow-hidden shadow-sm hover:shadow-xl transition-all duration-300 border border-gray-100" data-testid={`card-product-${product.id}`}>
        <div className="relative aspect-square overflow-hidden bg-gray-50">
          <button className="absolute inset-0 w-full h-full cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9B6FD1]" onClick={() => navigate(`/product/${product.id}`)} aria-label={`View details for ${product.name}`}>
            <ImageStack />
          </button>

          {images.length > 1 && (
            <>
              <button onClick={prevImg} className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 flex items-center justify-center rounded-full bg-white/80 shadow hover:bg-white transition-colors" aria-label="Previous image">
                <ChevronLeft className="w-4 h-4 text-gray-700" />
              </button>
              <button onClick={nextImg} className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 flex items-center justify-center rounded-full bg-white/80 shadow hover:bg-white transition-colors" aria-label="Next image">
                <ChevronRight className="w-4 h-4 text-gray-700" />
              </button>
              <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 flex gap-1">
                {images.map((_, i) => (
                  <button key={i} onClick={(e) => { e.stopPropagation(); setImgIndex(i); }}
                    className={`rounded-full transition-all duration-200 ${i === imgIndex ? "w-4 h-1.5 bg-[#9B6FD1]" : "w-1.5 h-1.5 bg-white/70 hover:bg-white"}`}
                    aria-label={`Image ${i + 1}`}
                  />
                ))}
              </div>
            </>
          )}

          {product.discount > 0 && !outOfStock && (
            <div className="absolute top-4 left-4 z-10 bg-[#9B6FD1] text-white text-xs font-bold px-3 py-1.5 rounded-full uppercase tracking-wider shadow-md pointer-events-none">{product.discount}% OFF</div>
          )}
          {isNew && !outOfStock && (
            <div className="absolute top-4 right-4 z-10 bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded-full uppercase tracking-wider shadow-md pointer-events-none">New</div>
          )}
          {outOfStock && (
            <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
              <span className="bg-black/70 text-white text-xs font-bold px-4 py-2 rounded-full uppercase tracking-wider">Out of Stock</span>
            </div>
          )}
          {!outOfStock && (
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/5 transition-colors duration-300 z-10 pointer-events-none" />
          )}
        </div>

        <div className="p-6 flex flex-col flex-1">
          <h3 className="text-xl font-serif text-gray-900 mb-2">{product.name}</h3>
          {product.sizes && product.sizes.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-2">
              {product.sizes.map((s) => (
                <span key={s} className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200">
                  {s}
                </span>
              ))}
            </div>
          )}
          <div className="flex items-center gap-3 mb-3">
            <span className="text-xl font-bold text-gray-900">₹{product.price}</span>
            {product.originalPrice > product.price && <span className="text-sm text-gray-400 line-through">₹{product.originalPrice}</span>}
            {outOfStock && <span className="text-xs font-semibold text-red-500 bg-red-50 px-2 py-0.5 rounded-full">Out of Stock</span>}
          </div>
          {/* Variant pills — desktop grid */}
          {hasVariants && (
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              {allVariants.filter((v) => v.stock > 0).slice(0, 6).map((v) => (
                <button key={v.id} onClick={(e) => selectVariant(v.id, e)}
                  className={`w-5 h-5 rounded-full border-2 shrink-0 transition-all ${
                    v.id === selectedVariantId
                      ? "border-[#9B6FD1] scale-125"
                      : "border-gray-300 hover:border-[#9B6FD1]/60"
                  }`}
                  style={{ backgroundColor: v.color || "#e5e7eb" }}
                  aria-label={v.label}
                  title={v.label}
                />
              ))}
              {allVariants.filter((v) => v.stock > 0).length > 6 && (
                <span className="text-[10px] text-gray-400">+{allVariants.filter((v) => v.stock > 0).length - 6} more</span>
              )}
            </div>
          )}
          <div className="mt-auto">
            {cartQty > 0 ? (
              <div className="flex items-center justify-between bg-[#F3EEFB] rounded-2xl px-4 py-2.5">
                <button
                  onClick={(e) => { e.stopPropagation(); const varId = selectedVariantId === "__base" ? undefined : selectedVariantId; updateQuantity(product.id, -1, varId); }}
                  className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white text-[#9B6FD1] transition-colors"
                  aria-label="Remove one"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="text-base font-bold text-[#9B6FD1] min-w-[24px] text-center">{cartQty}</span>
                <button
                  onClick={(e) => { e.stopPropagation(); handleAddToCart(); }}
                  disabled={cartQty >= activeStock}
                  className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white text-[#9B6FD1] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  aria-label="Add one more"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Button variant="outline" className="w-full border-[#9B6FD1] text-[#9B6FD1] hover:bg-[#9B6FD1]/5 rounded-full disabled:opacity-40 disabled:cursor-not-allowed" onClick={handleAddToCart} disabled={outOfStock} data-testid={`btn-add-to-cart-${product.id}`}>Add to Cart</Button>
                <Button className="w-full bg-[#9B6FD1] hover:bg-[#8a5fc0] text-white rounded-full shadow-md hover:shadow-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed" onClick={handleBuyNow} disabled={outOfStock} data-testid={`btn-buy-now-${product.id}`}>Buy Now</Button>
              </div>
            )}
          </div>
          {stockMsg && (
            <p className="text-xs text-amber-600 font-medium text-center mt-2">
              Only {activeStock} {selectedVariant?.label ? `(${selectedVariant.label})` : ""} in stock
            </p>
          )}
        </div>
      </div>

    </>
  );
}
