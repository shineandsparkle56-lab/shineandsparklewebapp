import { useState, useRef, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Minus, Plus, X, ShoppingBag, MessageCircle,
  Sparkles, Loader2, MapPin, CheckCircle2, AlertCircle, Truck, User, ChevronRight, ChevronLeft, Gift, Tag,
} from "lucide-react";
import { useCart, WHATSAPP_NUMBER, cartItemKey } from "../context/CartContext";
import { imgUrl } from "../lib/imgUrl";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { supabase } from "../lib/supabase";
import { AutocompleteInput } from "./ui/AutocompleteInput";
import { INDIA_STATES, getCitiesForState } from "../data/indiaCitiesStates";
import { useReferral } from "../hooks/useReferral";

type PaymentMode = "prepaid" | "cod";
type Step = 1 | 2 | 3;

interface ShippingResult {
  serviceable: boolean;
  courierName?: string;
  estimatedDays?: number;
  shippingCharge?: number;
  codCharge?: number;
  pickupPincode?: string;
  message?: string;
  isLocalZone?: boolean;
}

interface CustomerInfo {
  name: string;
  mobile: string;
  address: string;
  city: string;
  state: string;
}

function estimateWeight(totalItems: number): number {
  // Each product weighs 10 g (0.01 kg); Shiprocket minimum is 0.5 kg
  return Math.max(0.5, parseFloat((totalItems * 0.01).toFixed(2)));
}

const INPUT_CLASS =
  "w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/40 bg-white placeholder:text-gray-400";

const STEP_LABELS: Record<Step, string> = {
  1: "Cart",
  2: "Delivery",
  3: "Details",
};

import { useSettings } from "../hooks/useSettings";
import moment from "moment";
import { apiUrl } from "../lib/apiUrl";

export function CartDrawer() {
  const { isCartOpen, setIsCartOpen, cart, removeFromCart, removeComboFromCart, updateQuantity, patchCartItem, subtotal, totalItems, shippingCredit, addMoreMode, setAddMoreMode } = useCart();
  const { codEnabled, minOrderValue, defaultPickupPincodes, localDeliveryZones } = useSettings();

  // Step state
  const [step, setStep] = useState<Step>(1);

  // Customer info
  const [customer, setCustomer] = useState<CustomerInfo>({ name: "", mobile: "", address: "", city: "", state: "" });

  // Delivery / shipping
  const [pincode, setPincode] = useState("");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("prepaid");
  const [shipping, setShipping] = useState<ShippingResult | null>(null);
  const [checkingRate, setCheckingRate] = useState(false);
  const [rateError, setRateError] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);
  const [cartValidationError, setCartValidationError] = useState<string | null>(null);
  const pincodeRef = useRef<HTMLInputElement>(null);

  // If admin disables COD while cart is open, fall back to prepaid
  useEffect(() => {
    if (!codEnabled) setPaymentMode("prepaid");
  }, [codEnabled]);

  // Referral code
  const { referralCode, referralInfo, isValidating, isValid, setManualCode, clearReferral } = useReferral();
  const [refInput, setRefInput] = useState("");

  const [sheetContentEl, setSheetContentEl] = useState<HTMLElement | null>(null);
  const onSheetContent = useCallback((node: HTMLElement | null) => {
    setSheetContentEl(node);
  }, []);

  const rawShippingCharge = shipping?.serviceable ? (shipping.shippingCharge ?? 0) : 0;
  const rawCodCharge = paymentMode === "cod" && shipping?.serviceable ? (shipping.codCharge ?? 0) : 0;
  // Apply per-product shipping credits — first reduce shipping, then COD, never go below ₹0
  const shippingCharge = Math.max(0, rawShippingCharge - shippingCredit);
  const creditRemainingAfterShipping = Math.max(0, shippingCredit - rawShippingCharge);
  const codCharge = Math.max(0, rawCodCharge - creditRemainingAfterShipping);
  const shippingSaved = rawShippingCharge > 0 ? Math.min(shippingCredit, rawShippingCharge) : 0;
  const codSaved = rawCodCharge > 0 ? Math.min(creditRemainingAfterShipping, rawCodCharge) : 0;
  const grandTotal = subtotal + shippingCharge + codCharge;

  const setC = (k: keyof CustomerInfo, v: string) =>
    setCustomer((prev) => ({ ...prev, [k]: v }));

  const customerComplete =
    customer.name.trim() !== "" &&
    /^\d{10}$/.test(customer.mobile) &&
    customer.address.trim() !== "" &&
    customer.city.trim() !== "" &&
    customer.state.trim() !== "";

  const belowMinOrder = minOrderValue > 0 && subtotal < minOrderValue;
  const canCheckout = customerComplete && shipping?.serviceable === true && !belowMinOrder;

  // Reset step when drawer closes
  const handleOpenChange = (open: boolean) => {
    setIsCartOpen(open);
    if (!open) setStep(1);
    if (open) setAddMoreMode(null); // clear nudge mode when user opens cart
  };

  // ── Shipping API ─────────────────────────────────────────────
  const callShippingAPI = async (pc: string, mode: PaymentMode) => {
    setCheckingRate(true);
    setShipping(null);
    setRateError("");

    // ── Local delivery zone check (bypasses Shiprocket) ──────
    const localZone = localDeliveryZones.find((z) => z.pincode.trim() === pc.trim());
    if (localZone) {
      setShipping({
        serviceable: true,
        courierName: localZone.label || "Local Delivery",
        estimatedDays: localZone.days,
        shippingCharge: localZone.charge,
        codCharge: 0,
        pickupPincode: undefined,
        isLocalZone: true,
      });
      setCheckingRate(false);
      return;
    }

    try {
      const res = await fetch(apiUrl("/api/shipping-rate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pincode: pc,
          cod: mode === "cod",
          weight: estimateWeight(totalItems),
          orderValue: subtotal,
          ...(defaultPickupPincodes.length > 0 ? { pickupPincodes: defaultPickupPincodes } : {}),
        }),
      });
      const text = await res.text();
      if (!text) throw new Error("No response from server.");
      let data: ShippingResult & { error?: string };
      try { data = JSON.parse(text); } catch { throw new Error("Unexpected server response."); }
      if (!res.ok) throw new Error(data.error ?? "Failed to fetch rate");
      setShipping(data);
    } catch (err) {
      setRateError(err instanceof Error ? err.message : "Could not check rate. Try again.");
    } finally {
      setCheckingRate(false);
    }
  };

  const checkShippingRate = async () => {
    if (!/^\d{6}$/.test(pincode)) { setRateError("Enter a valid 6-digit pincode."); return; }
    await callShippingAPI(pincode, paymentMode);
  };

  const handlePaymentModeChange = async (mode: PaymentMode) => {
    setPaymentMode(mode);
    if (pincode.length === 6 && shipping !== null) await callShippingAPI(pincode, mode);
  };

  // Auto-fetch state & city from India Post API when pincode is 6 digits
  const fetchPincodeDetails = async (pc: string) => {
    try {
      const res = await fetch(`https://api.postalpincode.in/pincode/${pc}`);
      const data = await res.json();
      if (
        Array.isArray(data) &&
        data[0]?.Status === "Success" &&
        data[0]?.PostOffice?.length
      ) {
        const po = data[0].PostOffice[0];
        const state = po.State ?? "";
        const city = po.District ?? po.Division ?? "";
        // Only prefill if fields are still empty (don't overwrite user input)
        setCustomer((prev) => ({
          ...prev,
          state: prev.state || state,
          city: prev.city || city,
        }));
      }
    } catch {
      // Silently ignore — pincode lookup is best-effort
    }
  };

  // Auto-check when 6 digits entered
  const handlePincodeChange = (v: string) => {
    const cleaned = v.replace(/\D/g, "").slice(0, 6);
    setPincode(cleaned);
    if (cleaned.length < 6) { setShipping(null); setRateError(""); }
    if (cleaned.length === 6) {
      callShippingAPI(cleaned, paymentMode);
      fetchPincodeDetails(cleaned);
    }
  };

  // ── WhatsApp checkout ─────────────────────────────────────────
  const checkoutWhatsApp = async () => {
    setCheckingOut(true);
    setCartValidationError(null);

    // ── Pre-checkout server validation ────────────────────────────────────
    // Fetch live price/stock from Supabase right now — hard guarantee that
    // no stale data reaches the order, regardless of how long the tab was open.
    const regularItems = cart.filter((i) => i.itemType !== "combo");
    if (regularItems.length > 0) {
      const productIds = [...new Set(regularItems.map((i) => i.product.id))];
      const { data: liveRows, error: fetchErr } = await supabase
        .from("products")
        .select("id, name, price, original_price, stock, variants, shipping_credit, wholesale_price, client_wholesale_price, discount, image, images, category, description, tags, sizes, base_variant_label, base_variant_color")
        .in("id", productIds);

      if (fetchErr) {
        setCartValidationError("Could not verify prices. Please check your connection and try again.");
        setCheckingOut(false);
        return;
      }

      // Issues that BLOCK the order (item gone / out of stock)
      const blockingIssues: string[] = [];
      // Issues that are informational (price/qty updated automatically)
      const infoIssues: string[] = [];

      for (const item of regularItems) {
        const row = liveRows?.find((r) => r.id === item.product.id);

        if (!row) {
          blockingIssues.push(`"${item.product.name}" is no longer available and was removed.`);
          removeFromCart(item.product.id, item.variantId);
          continue;
        }

        // Build a full live Product from the row so patchCartItem can replace the snapshot
        const liveProduct: import("../data/products").Product = {
          id:                    row.id,
          name:                  row.name,
          category:              row.category,
          price:                 row.price,
          originalPrice:         row.original_price ?? row.price,
          discount:              row.discount ?? 0,
          image:                 row.image,
          images:                Array.isArray(row.images) && row.images.length ? row.images : [row.image],
          description:           row.description ?? "",
          stock:                 typeof row.stock === "number" ? row.stock : 99,
          shipping_credit:       typeof row.shipping_credit === "number" ? row.shipping_credit : 0,
          wholesale_price:       typeof row.wholesale_price === "number" ? row.wholesale_price : 0,
          client_wholesale_price: typeof row.client_wholesale_price === "number" ? row.client_wholesale_price : 0,
          variants:              Array.isArray(row.variants) ? row.variants : [],
          base_variant_label:    row.base_variant_label ?? undefined,
          base_variant_color:    row.base_variant_color ?? undefined,
          tags:                  Array.isArray(row.tags) ? row.tags : [],
          sizes:                 Array.isArray(row.sizes) ? row.sizes : [],
        };

        const liveVariant = item.variantId
          ? liveProduct.variants?.find((v) => v.id === item.variantId)
          : undefined;

        const liveStock  = liveVariant ? liveVariant.stock : liveProduct.stock;
        const livePrice  = liveVariant?.price ?? liveProduct.price;
        const cartPrice  = item.variantId
          ? item.product.variants?.find((v) => v.id === item.variantId)?.price ?? item.product.price
          : item.product.price;

        if (liveStock <= 0) {
          blockingIssues.push(`"${item.product.name}" is now out of stock and was removed.`);
          removeFromCart(item.product.id, item.variantId);
          continue;
        }

        // Clamp quantity to live stock
        const clampedQty = Math.min(item.quantity, liveStock);

        if (livePrice !== cartPrice) {
          infoIssues.push(`Price of "${item.product.name}" updated to ₹${livePrice}.`);
        } else if (clampedQty !== item.quantity) {
          infoIssues.push(`Quantity of "${item.product.name}" reduced to ${clampedQty} (stock limit).`);
        }

        // Always patch — replaces snapshot with live product + clamped qty
        // If nothing changed patchCartItem is a no-op in effect (same values)
        patchCartItem(item.product.id, item.variantId, liveProduct, clampedQty);
      }

      // Blocking issues — order cannot proceed, show error and return
      if (blockingIssues.length > 0) {
        setCartValidationError(blockingIssues.join(" ") + " Please review your cart.");
        setCheckingOut(false);
        return;
      }

      // Info issues — cart was silently updated, show banner and let customer
      // confirm the new total before proceeding (they just tap once more)
      if (infoIssues.length > 0) {
        setCartValidationError(infoIssues.join(" ") + " Cart updated — please confirm the new total and tap again.");
        setCheckingOut(false);
        return;
      }
    }
    const lines = cart
      .map((i) => {
        // Combo box item
        if (i.itemType === "combo") {
          const slotLines = (i.comboSlots ?? [])
            .map((s, idx) => `  ${idx + 1}. ${s.product.name}${s.variantLabel ? ` (${s.variantLabel})` : ""}`)
            .join("\n");
          return `*${i.comboBoxName}* (Build Your Box · ${i.comboSlots?.length ?? 0} items) - Rs. ${i.comboBoxPrice}\n${slotLines}`;
        }
        // Regular item
        const variant = i.variantId ? i.product.variants?.find((v) => v.id === i.variantId) : undefined;
        const price = (variant?.price ?? i.product.price) * i.quantity;
        const variantStr = i.variantLabel ? ` (${i.variantLabel})` : "";
        const sizeStr = i.selectedSize ? ` [Size: ${i.selectedSize}]` : "";
        return `${i.product.name}${variantStr}${sizeStr} x${i.quantity} - Rs. ${price}`;
      })
      .join("\n");
    const shippingLine = shipping?.serviceable
      ? `\nShipping: Rs. ${shippingCharge}${codCharge > 0 ? `\nCOD Charge: Rs. ${codCharge}` : ""}`
      : "";
    const waMsg =
      `Hi Shine and Sparkle! I want to place an order:\n\n` +
      `*Customer Details*\n` +
      `Name: ${customer.name}\n` +
      `Mobile: ${customer.mobile}\n` +
      `Address: ${customer.address}\n` +
      `City: ${customer.city}\n` +
      `State: ${customer.state}\n` +
      `PIN Code: ${pincode}\n` +
      `Payment: ${paymentMode === "cod" ? "Cash on Delivery" : "Online / Prepaid"}\n\n` +
      `*Items Ordered*\n${lines}\n\n` +
      `Subtotal: Rs. ${subtotal}${shippingLine}\n` +
      `*Grand Total: Rs. ${grandTotal}*\n\n` +
      `Please confirm my order.`;
    const waUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(waMsg)}`;
    try {
      await supabase.from("orders").insert({
        items: cart.map((item) => {
          // Combo box item — store as a special item with sub-slots
          if (item.itemType === "combo") {
            return {
              product: {
                id:              item.comboBoxId ?? 0,
                name:            item.comboBoxName ?? "",
                category:        "combo-box",
                price:           item.comboBoxPrice ?? 0,
                original_price:  item.comboBoxPrice ?? 0,
                discount:        0,
                wholesale_price: 0,
                shipping_credit: 0,
                image:           item.product.image,
                images:          item.product.images ?? [],
              },
              quantity:      1,
              variant_id:    null,
              variant_label: null,
              combo_slots:   (item.comboSlots ?? []).map((s) => ({
                product_id:    s.product.id,
                product_name:  s.product.name,
                variant_id:    s.variantId ?? null,
                variant_label: s.variantLabel ?? null,
                image:         s.variantImage ?? s.product.image,
              })),
            };
          }
          // Regular item
          const variant = item.variantId ? item.product.variants?.find((v) => v.id === item.variantId) : undefined;
          return {
            product: {
              id: item.product.id,
              name: item.product.name,
              category: item.product.category,
              price: variant?.price ?? item.product.price,
              original_price: item.product.originalPrice ?? item.product.price,
              discount: item.product.discount ?? 0,
              wholesale_price: item.product.wholesale_price ?? 0,
              client_wholesale_price: item.product.client_wholesale_price ?? 0,
              shipping_credit: item.product.shipping_credit ?? 0,
              image: item.variantImage || (item.product.images?.length ? item.product.images[0] : item.product.image),
              images: (item.variantId && item.product.variants?.find(v => v.id === item.variantId)?.images?.length)
                ? item.product.variants!.find(v => v.id === item.variantId)!.images
                : (item.product.images ?? [item.product.image]),
              // Snapshot HSN and GST rate at order time so invoices are immutable
              hsn_code: item.product.hsn_code ?? null,
              gst_rate: item.product.gst_rate ?? null,
            },
            quantity: item.quantity,
            variant_id: item.variantId ?? null,
            variant_label: item.variantLabel ?? null,
            selected_size: item.selectedSize ?? null,
          };
        }),
        subtotal,
        shipping_charge: shippingCharge,
        cod_charge: codCharge,
        grand_total: grandTotal,
        raw_shipping_charge: rawShippingCharge,
        raw_cod_charge: rawCodCharge,
        courier_name: shipping?.courierName ?? null,
        pickup_pincode: shipping?.pickupPincode ?? null,
        pincode: pincode || "",
        payment_mode: paymentMode,
        customer_name: customer.name,
        customer_mobile: customer.mobile,
        customer_address: customer.address,
        customer_city: customer.city,
        customer_state: customer.state,
        referral_code: (isValid && referralCode) ? referralCode : null,
      });
    } catch (err) {
      console.error("Failed to save order:", err);
    }
    setCheckingOut(false);
    window.open(waUrl, "_blank");
  };

  // ── Step indicator ────────────────────────────────────────────
  const StepIndicator = () => (
    <div className="flex items-center justify-center gap-0 px-5 py-3 border-b border-gray-100">
      {([1, 2, 3] as Step[]).map((s, idx) => (
        <div key={s} className="flex items-center">
          <div className="flex flex-col items-center gap-0.5">
            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-200 ${step === s
                ? "bg-[#9B6FD1] text-white shadow-md shadow-purple-200"
                : step > s
                  ? "bg-green-500 text-white"
                  : "bg-gray-100 text-gray-400"
              }`}>
              {step > s ? <CheckCircle2 className="w-4 h-4" /> : s}
            </div>
            <span className={`text-[10px] font-semibold transition-colors ${step === s ? "text-[#9B6FD1]" : step > s ? "text-green-500" : "text-gray-400"}`}>
              {STEP_LABELS[s]}
            </span>
          </div>
          {idx < 2 && (
            <div className={`w-12 h-0.5 mx-1 mb-4 rounded transition-colors duration-300 ${step > s ? "bg-green-400" : "bg-gray-200"}`} />
          )}
        </div>
      ))}
    </div>
  );

  // ── Mini order summary bar (Steps 2 & 3) ─────────────────────
  const MiniSummary = () => (
    <div className="mx-4 mt-3 flex items-center justify-between bg-[#F3EEFB]/80 rounded-xl px-3 py-2">
      <div className="flex items-center gap-1.5 text-xs text-gray-500">
        <ShoppingBag className="w-3.5 h-3.5 text-[#9B6FD1]" />
        <span>{totalItems} item{totalItems !== 1 ? "s" : ""}</span>
      </div>
      <span className="text-sm font-bold text-gray-900">₹{subtotal}</span>
    </div>
  );

  return (
    <Sheet open={isCartOpen} onOpenChange={handleOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md flex flex-col p-0 h-full [&>button]:top-[calc(env(safe-area-inset-top)+0.875rem)] [&>button]:right-3.5 [&>button]:w-7 [&>button]:h-7 [&>button]:rounded-full [&>button]:bg-gray-100 [&>button]:hover:bg-gray-200 [&>button]:opacity-100 [&>button]:flex [&>button]:items-center [&>button]:justify-center" data-testid="cart-drawer" ref={onSheetContent}>

        {/* Header */}
        <SheetHeader className="px-5 pb-3 border-b border-gray-100 shrink-0" style={{ paddingTop: "calc(env(safe-area-inset-top) + 1.25rem)" }}>
          <SheetTitle className="font-serif text-xl text-gray-900 flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 fill-[#9B6FD1] text-[#9B6FD1]" />
            Your Cart
            {totalItems > 0 && <span className="ml-1 text-sm font-normal text-gray-400">({totalItems} items)</span>}
          </SheetTitle>
        </SheetHeader>

        {/* Empty state */}
        {cart.length === 0 && (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center px-8">
            <div className="w-20 h-20 rounded-full bg-[#F3EEFB] flex items-center justify-center">
              <Sparkles className="w-9 h-9 text-[#9B6FD1]" />
            </div>
            <p className="text-gray-700 font-medium">Your cart is empty</p>
            <button onClick={() => setIsCartOpen(false)} className="text-sm text-[#9B6FD1] font-medium underline underline-offset-2">Browse Collection</button>
          </div>
        )}

        {cart.length > 0 && (
          <>
            <StepIndicator />

            <div className="flex-1 overflow-y-auto">
              <AnimatePresence mode="wait">

                {/* ═══════════════════════════════════════════
                    STEP 1 — Cart Review
                ═══════════════════════════════════════════ */}
                {step === 1 && (
                  <motion.div key="step1" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} transition={{ duration: 0.2 }}>
                    <div className="px-4 pt-4 pb-2 space-y-3">
                      <AnimatePresence initial={false}>
                        {cart.map((item) => {
                          const itemKey = item.comboCartKey ?? cartItemKey(item);

                          // ── Combo box card ───────────────────────────────
                          if (item.itemType === "combo") {
                            return (
                              <motion.div
                                key={itemKey}
                                initial={{ opacity: 0, x: 24 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 24, height: 0 }}
                                transition={{ duration: 0.22, ease: "easeOut" }}
                                className="bg-[#F3EEFB]/70 rounded-2xl p-3 relative border border-[#9B6FD1]/20"
                              >
                                {/* Remove button */}
                                <button
                                  onClick={() => removeComboFromCart(itemKey)}
                                  className="absolute top-3 right-3 w-6 h-6 flex items-center justify-center text-gray-300 hover:text-red-400 transition-colors"
                                  aria-label={`Remove ${item.comboBoxName}`}
                                >
                                  <X className="w-4 h-4" />
                                </button>

                                {/* Header row */}
                                <div className="flex items-start gap-3 pr-6">
                                  {item.product.image ? (
                                    <img
                                      src={imgUrl(item.product.image, "full")}
                                      alt={item.comboBoxName}
                                      className="w-14 h-14 object-cover rounded-xl flex-shrink-0"
                                    />
                                  ) : (
                                    <div className="w-14 h-14 rounded-xl bg-[#9B6FD1]/10 flex items-center justify-center shrink-0">
                                      <Gift className="w-6 h-6 text-[#9B6FD1]" />
                                    </div>
                                  )}
                                  <div className="flex-1 min-w-0">
                                    <p className="font-serif text-gray-900 text-sm font-semibold leading-snug">
                                      {item.comboBoxName}
                                    </p>
                                    <span className="inline-block text-[10px] font-bold text-[#9B6FD1] bg-white border border-[#9B6FD1]/20 px-2 py-0.5 rounded-full mt-0.5">
                                      Build Your Box · {item.comboSlots?.length ?? 0} items
                                    </span>
                                    <p className="text-base font-bold text-gray-900 mt-1">₹{item.comboBoxPrice}</p>
                                  </div>
                                </div>

                                {/* Sub-items list */}
                                {(item.comboSlots ?? []).length > 0 && (
                                  <div className="mt-2.5 space-y-1.5 pl-1">
                                    {(item.comboSlots ?? []).map((slot, si) => (
                                      <div key={si} className="flex items-center gap-2">
                                        <img
                                          src={imgUrl(slot.variantImage ?? slot.product.image, "full")}
                                          alt={slot.product.name}
                                          className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white"
                                        />
                                        <div className="min-w-0">
                                          <p className="text-[11px] text-gray-700 font-medium truncate">{slot.product.name}</p>
                                          {slot.variantLabel && (
                                            <p className="text-[10px] text-[#9B6FD1]">{slot.variantLabel}</p>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </motion.div>
                            );
                          }

                          // ── Regular item card ────────────────────────────
                          const variant = item.variantId
                            ? item.product.variants?.find((v) => v.id === item.variantId)
                            : undefined;
                          const itemStock = variant ? variant.stock : item.product.stock;
                          const itemPrice = (variant?.price ?? item.product.price) * item.quantity;
                          const itemImage = imgUrl(
                            item.variantImage
                            || (item.product.images?.length ? item.product.images[0] : item.product.image),
                            "full"
                          );
                          return (
                            <motion.div
                              key={itemKey}
                              initial={{ opacity: 0, x: 24 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: 24, height: 0 }}
                              transition={{ duration: 0.22, ease: "easeOut" }}
                              className="flex gap-3 bg-[#F3EEFB]/50 rounded-2xl p-3 relative"
                              data-testid={`cart-item-${itemKey}`}
                            >
                              <img
                                src={itemImage}
                                alt={item.product.name}
                                className="w-24 h-24 object-cover rounded-xl flex-shrink-0"
                              />
                              <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                                <div className="pr-6">
                                  <p className="font-serif text-gray-900 text-base leading-snug line-clamp-2">{item.product.name}</p>
                                  {item.variantLabel && (
                                    <span className="inline-block text-[10px] font-semibold text-[#9B6FD1] bg-[#F3EEFB] border border-[#9B6FD1]/20 px-2 py-0.5 rounded-full mt-0.5">
                                      {item.variantLabel}
                                    </span>
                                  )}
                                  {item.selectedSize && (
                                    <span className="inline-block text-[10px] font-semibold text-gray-600 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded-full mt-0.5 ml-1">
                                      Size: {item.selectedSize}
                                    </span>
                                  )}
                                  <p className="text-xs text-gray-400 mt-0.5 capitalize">{item.product.category}</p>
                                </div>
                                <div className="flex items-center justify-between mt-2">
                                  <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-full px-2 py-1 shadow-sm">
                                    <button onClick={() => updateQuantity(item.product.id, -1, item.variantId)} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-[#F3EEFB] text-gray-500 hover:text-[#9B6FD1] transition-colors" data-testid={`qty-decrease-${itemKey}`}>
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="text-sm font-bold text-gray-800 w-6 text-center">{item.quantity}</span>
                                    <button onClick={() => updateQuantity(item.product.id, 1, item.variantId)} disabled={item.quantity >= itemStock} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-[#F3EEFB] text-gray-500 hover:text-[#9B6FD1] transition-colors disabled:opacity-30 disabled:cursor-not-allowed" data-testid={`qty-increase-${itemKey}`}>
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                  <span className="font-bold text-gray-900 text-base">₹{itemPrice}</span>
                                </div>
                                {item.quantity >= itemStock && (
                                  <p className="text-[11px] text-red-500 font-medium mt-1.5">Only {itemStock} in stock</p>
                                )}
                              </div>
                              <button onClick={() => removeFromCart(item.product.id, item.variantId)} className="absolute top-3 right-3 w-6 h-6 flex items-center justify-center text-gray-300 hover:text-red-400 transition-colors" aria-label={`Remove ${item.product.name}`}>
                                <X className="w-4 h-4" />
                              </button>
                            </motion.div>
                          );
                        })}
                      </AnimatePresence>
                    </div>


                  </motion.div>
                )}

                {/* ═══════════════════════════════════════════
                    STEP 2 — Delivery
                ═══════════════════════════════════════════ */}
                {step === 2 && (
                  <motion.div key="step2" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} transition={{ duration: 0.2 }}>
                    <MiniSummary />
                    <div className="mx-4 mt-3 bg-[#F3EEFB]/60 rounded-2xl p-4 space-y-4">
                      <p className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#9B6FD1]" />
                        Delivery & Shipping
                      </p>

                      {/* Pincode — auto-checks on 6 digits */}
                      <div>
                        <label className="text-xs font-semibold text-gray-500 mb-1.5 block">PIN Code</label>
                        <div className="relative">
                          <input
                            ref={pincodeRef}
                            type="tel"
                            inputMode="numeric"
                            maxLength={6}
                            value={pincode}
                            onChange={(e) => handlePincodeChange(e.target.value)}
                            placeholder="Enter 6-digit pincode"
                            className={INPUT_CLASS + " pr-10"}
                          />
                          {checkingRate && (
                            <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-[#9B6FD1]" />
                          )}
                          {shipping?.serviceable && !checkingRate && (
                            <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-green-500" />
                          )}
                        </div>
                      </div>

                      {/* Error */}
                      {rateError && (
                        <div className="flex items-center gap-2 text-red-500 text-xs bg-red-50 rounded-xl px-3 py-2">
                          <AlertCircle className="w-4 h-4 flex-shrink-0" />
                          {rateError}
                        </div>
                      )}

                      {/* Shipping result */}
                      <AnimatePresence>
                        {shipping && !checkingRate && (
                          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                            className={`rounded-xl px-3 py-3 ${shipping.serviceable ? "bg-green-50 border border-green-200" : "bg-red-50 border border-red-200"}`}>
                            {shipping.serviceable ? (
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <CheckCircle2 className="w-4 h-4 text-green-600 flex-shrink-0" />
                                  <div>
                                    <p className="text-sm font-semibold text-green-800">Delivery available</p>
                                    <p className="text-xs text-green-600">
                                      By {moment().add((parseInt(String(shipping.estimatedDays ?? 0), 10) || 0) + (shipping.isLocalZone ? 0 : 2), "days").format("ddd, D MMM")}
                                      {rawCodCharge > 0 ? ` • COD: ₹${codCharge}${codSaved > 0 ? ` (₹${codSaved} saved)` : ""}` : ""}
                                    </p>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <p className="text-xs text-gray-500">Shipping</p>
                                  {shippingSaved > 0 && (
                                    <p className="text-xs line-through text-gray-400">₹{rawShippingCharge}</p>
                                  )}
                                  <p className={`text-base font-bold ${shippingCharge === 0 ? "text-green-600" : "text-[#9B6FD1]"}`}>
                                    {shippingCharge === 0 ? "FREE" : `₹${shippingCharge}`}
                                  </p>
                                  {shippingSaved > 0 && shippingCharge > 0 && (
                                    <p className="text-[10px] text-green-600 font-semibold">you save ₹{shippingSaved}</p>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 text-red-600">
                                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                                <p className="text-sm">{shipping.message ?? "Delivery not available to this pincode."}</p>
                              </div>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {!shipping && !checkingRate && !rateError && (
                        <div className="flex items-center gap-2 text-gray-400 text-xs">
                          <Truck className="w-4 h-4 flex-shrink-0" />
                          Enter pincode to check delivery charges
                        </div>
                      )}

                      {/* ── Add more products nudge ── */}
                      {shipping?.serviceable && (shippingCharge > 0 || codCharge > 0) && (
                        <motion.div
                          initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                          className="rounded-xl bg-gradient-to-br from-[#F3EEFB] to-white border border-[#9B6FD1]/20 px-4 py-3 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <Truck className="w-4 h-4 text-[#9B6FD1]" />
                              <span className="text-xs font-bold text-gray-700">Lower your delivery charge</span>
                            </div>
                            <span className="text-xs font-bold text-[#9B6FD1]">
                              ₹{shippingCharge + codCharge} left
                            </span>
                          </div>

                          {/* Progress bar */}
                          <div className="h-2 rounded-full bg-[#9B6FD1]/15 overflow-hidden">
                            <motion.div
                              className="h-full rounded-full bg-gradient-to-r from-[#9B6FD1] to-[#c084fc]"
                              initial={{ width: 0 }}
                              animate={{
                                width: `${Math.min(100, Math.round(
                                  (shippingCredit / (rawShippingCharge + rawCodCharge)) * 100
                                ))}%`,
                              }}
                              transition={{ duration: 0.5, ease: "easeOut" }}
                            />
                          </div>

                          <p className="text-[11px] text-gray-500 leading-relaxed">
                            {shippingCredit > 0
                              ? `You've already reduced delivery by ₹${shippingCredit}. Add more products to bring it down further and get `
                              : `The more products you add, the less you pay for delivery. Keep adding to get `}
                            <span className="font-bold text-green-600">free delivery</span>!
                          </p>

                          <button
                            onClick={() => {
                              setAddMoreMode({ shippingCharge, rawTotal: rawShippingCharge + rawCodCharge });
                              setIsCartOpen(false);
                              setTimeout(() => {
                                const el = document.getElementById("products") ?? document.getElementById("shop");
                                el?.scrollIntoView({ behavior: "smooth", block: "start" });
                              }, 300);
                            }}
                            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#9B6FD1]/10 hover:bg-[#9B6FD1]/20 text-[#9B6FD1] text-xs font-semibold transition-colors"
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            Add more & save ₹{shippingCharge + codCharge} on delivery
                          </button>
                        </motion.div>
                      )}

                      {/* Already free shipping celebration */}
                      {shipping?.serviceable && shippingCharge === 0 && codCharge === 0 && shippingSaved > 0 && (
                        <div className="rounded-xl bg-green-50 border border-green-200 px-4 py-3 flex items-center gap-2">
                          <span className="text-lg">🎉</span>
                          <div>
                            <p className="text-xs font-bold text-green-700">You've got free delivery!</p>
                            <p className="text-[11px] text-green-600">You saved ₹{shippingSaved} on delivery by adding more products.</p>
                          </div>
                        </div>
                      )}

                      {/* Payment mode — only shown when COD is enabled */}
                      {codEnabled && (
                        <div>
                          <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Payment Method</label>
                          <div className="grid grid-cols-2 gap-2">
                            {(["prepaid", "cod"] as PaymentMode[]).map((mode) => (
                              <button key={mode} onClick={() => handlePaymentModeChange(mode)}
                                className={`py-2.5 rounded-xl text-sm font-semibold border-2 transition-all duration-200 ${paymentMode === mode
                                    ? "bg-[#9B6FD1] border-[#9B6FD1] text-white shadow-sm"
                                    : "bg-white border-gray-200 text-gray-600 hover:border-[#9B6FD1]/50"
                                  }`}>
                                {mode === "prepaid" ? "Online Payment" : "Cash on Delivery"}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {/* ═══════════════════════════════════════════
                    STEP 3 — Your Details
                ═══════════════════════════════════════════ */}
                {step === 3 && (
                  <motion.div key="step3" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} transition={{ duration: 0.2 }}>
                    <MiniSummary />

                    {/* Delivery summary pill */}
                    <div className="mx-4 mt-2 flex items-start gap-2 bg-green-50 border border-green-200 rounded-xl px-3 py-2.5">
                      <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                      <div className="text-xs text-green-700 space-y-0.5">
                        <p className="font-semibold">Delivering to PIN {pincode}</p>
                        <p>
                          Arrives by {moment().add((parseInt(String(shipping?.estimatedDays ?? 0), 10) || 0) + (shipping?.isLocalZone ? 0 : 2), "days").format("ddd, D MMM")}
                          {" "}· {paymentMode === "cod" ? "Cash on Delivery" : "Online Payment"}
                        </p>
                        <p>
                          {shippingCharge === 0 ? "🎉 Free shipping applied" : `Shipping ₹${shippingCharge}${shippingSaved > 0 ? ` (₹${shippingSaved} saved)` : ""}`}
                          {(codCharge > 0 || codSaved > 0) && ` · COD ${codCharge === 0 ? "free" : `₹${codCharge}`}${codSaved > 0 ? ` (₹${codSaved} saved)` : ""}`}
                        </p>
                      </div>
                    </div>

                    <div className="mx-4 mt-3 bg-[#F3EEFB]/60 rounded-2xl p-4 space-y-3">
                      <p className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-[#9B6FD1]" />
                        Your Details
                      </p>
                      <div className="space-y-2.5">
                        <input type="text" placeholder="Full Name *" value={customer.name} onChange={(e) => setC("name", e.target.value)} className={INPUT_CLASS} />
                        <input type="tel" inputMode="numeric" maxLength={10} placeholder="Mobile Number (10 digits) *" value={customer.mobile} onChange={(e) => setC("mobile", e.target.value.replace(/\D/g, "").slice(0, 10))} className={INPUT_CLASS} />
                        <textarea rows={2} placeholder="House No., Street, Area *" value={customer.address} onChange={(e) => setC("address", e.target.value)} className={INPUT_CLASS + " resize-none"} />
                        <div className="grid grid-cols-2 gap-2">
                          <AutocompleteInput
                            value={customer.state}
                            onChange={(val) => { setC("state", val); if (val !== customer.state) setC("city", ""); }}
                            options={INDIA_STATES}
                            placeholder="State *"
                            className={INPUT_CLASS}
                            portalContainer={sheetContentEl}
                          />
                          <AutocompleteInput
                            value={customer.city}
                            onChange={(val) => setC("city", val)}
                            options={getCitiesForState(customer.state)}
                            placeholder={customer.state ? "City *" : "Select state first"}
                            className={INPUT_CLASS}
                            disabled={!customer.state}
                            portalContainer={sheetContentEl}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Referral code section */}
                    <div className="mx-4 mt-3">
                      {/* Banner — shown when a valid code is active */}
                      {isValid && referralInfo ? (
                        <div className="flex items-center gap-2 bg-purple-50 border border-[#9B6FD1]/30 rounded-xl px-3 py-2.5">
                          <Gift className="w-4 h-4 text-[#9B6FD1] shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-[#6B35C2] leading-tight">
                              Referral by {referralInfo.referrerName}
                            </p>
                            <p className="text-[10px] text-[#9B6FD1]">Code: <span className="font-bold">{referralCode}</span></p>
                          </div>
                          <button
                            type="button"
                            onClick={() => { clearReferral(); setRefInput(""); }}
                            className="w-5 h-5 flex items-center justify-center rounded-full text-gray-400 hover:text-red-400 hover:bg-red-50 transition-colors shrink-0"
                            aria-label="Remove referral code"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        /* Input — collapsed to a single line */
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
                            <input
                              type="text"
                              placeholder="Referral code (optional)"
                              value={refInput}
                              onChange={(e) => setRefInput(e.target.value.toUpperCase().replace(/\s/g, ""))}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setManualCode(refInput); } }}
                              className={INPUT_CLASS + " pl-8 text-sm uppercase tracking-wide"}
                              maxLength={30}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setManualCode(refInput)}
                            disabled={!refInput || isValidating}
                            className="shrink-0 px-3 py-2.5 rounded-xl bg-[#9B6FD1] text-white text-xs font-semibold hover:bg-[#8a5fc0] transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                          >
                            {isValidating
                              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              : "Apply"}
                          </button>
                        </div>
                      )}
                      {/* Invalid feedback — shown after validation attempt when code not found */}
                      {!isValid && !isValidating && referralCode && (
                        <p className="text-[11px] text-red-500 mt-1.5 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" /> Invalid or inactive code.
                        </p>
                      )}
                    </div>
                  </motion.div>
                )}

              </AnimatePresence>
            </div>

            {/* ── Sticky Footer ── */}
            <div className="shrink-0 border-t border-gray-100 bg-white px-4 pt-3 pb-5 space-y-2.5">

              {/* Price summary — only on step 2 & 3 */}
              {step >= 2 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-sm text-gray-500">
                    <span>Subtotal</span><span>₹{subtotal}</span>
                  </div>
                  {shipping?.serviceable ? (
                    <>
                      <div className="flex justify-between text-sm text-gray-500">
                        <span>Shipping</span>
                        <div className="text-right">
                          {shippingSaved > 0 && (
                            <span className="line-through text-gray-300 text-xs mr-1">₹{rawShippingCharge}</span>
                          )}
                          <span className={shippingCharge === 0 ? "text-green-600 font-semibold" : ""}>
                            {shippingCharge === 0 ? "FREE" : `₹${shippingCharge}`}
                          </span>
                          {shippingSaved > 0 && (
                            <span className="ml-1 text-[10px] text-green-600 font-semibold">-₹{shippingSaved}</span>
                          )}
                        </div>
                      </div>
                      {(codCharge > 0 || codSaved > 0) && (
                        <div className="flex justify-between text-sm text-gray-500">
                          <span>COD Charge</span>
                          <div className="text-right">
                            {codSaved > 0 && (
                              <span className="line-through text-gray-300 text-xs mr-1">₹{rawCodCharge}</span>
                            )}
                            <span className={codCharge === 0 ? "text-green-600 font-semibold" : ""}>
                              {codCharge === 0 ? "FREE" : `₹${codCharge}`}
                            </span>
                            {codSaved > 0 && (
                              <span className="ml-1 text-[10px] text-green-600 font-semibold">-₹{codSaved}</span>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex justify-between text-xs text-gray-400">
                      <span>Shipping</span><span>Enter pincode to check</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center pt-1.5 border-t border-gray-100">
                    <span className="font-bold text-gray-900">Total</span>
                    <span className="text-2xl font-bold font-serif text-gray-900" data-testid="cart-subtotal">₹{grandTotal}</span>
                  </div>
                </div>
              )}

              {/* Step 1 footer */}
              {step === 1 && (
                <div className="space-y-2">
                  {/* Min order warning banner */}
                  {belowMinOrder && (
                    <div className="rounded-xl bg-[#F3EEFB] border border-[#9B6FD1]/30 px-3 py-3 space-y-2.5">
                      {/* Title row */}
                      <div className="flex items-center gap-2">
                        <ShoppingBag className="w-4 h-4 text-[#9B6FD1] flex-shrink-0" />
                        <p className="text-xs font-semibold text-[#6b3fa8] leading-none">
                          Minimum order ₹{minOrderValue}
                        </p>
                      </div>
                      {/* Progress bar */}
                      <div className="h-1.5 rounded-full bg-[#9B6FD1]/20 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#9B6FD1] to-[#c084fc] transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.round((subtotal / minOrderValue) * 100))}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-[#7c52b8]">
                        Add <span className="font-bold">₹{minOrderValue - subtotal}</span> more to unlock checkout.
                      </p>
                      {/* Browse button */}
                      <button
                        onClick={() => {
                          setIsCartOpen(false);
                          setTimeout(() => {
                            const el = document.getElementById("products") ?? document.getElementById("shop");
                            el?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }, 300);
                        }}
                        className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#9B6FD1] hover:bg-[#8a5fc0] active:scale-[0.98] text-white text-xs font-semibold transition-all shadow-sm shadow-purple-200"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Browse more products
                      </button>
                    </div>
                  )}
                  <div className="flex justify-between items-center py-1">
                    <span className="font-bold text-gray-900">Subtotal</span>
                    <span className="text-2xl font-bold font-serif text-gray-900" data-testid="cart-subtotal">₹{subtotal}</span>
                  </div>
                  <button
                    onClick={() => setStep(2)}
                    disabled={belowMinOrder}
                    className={`w-full flex items-center justify-center gap-2 font-semibold text-base rounded-2xl py-4 transition-all ${
                      belowMinOrder
                        ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                        : "bg-[#9B6FD1] hover:bg-[#8a5fc0] active:scale-[0.98] text-white shadow-md shadow-purple-200"
                    }`}
                  >
                    Continue to Delivery
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              )}

              {/* Step 2 footer */}
              {step === 2 && (
                <div className="flex gap-2">
                  <button onClick={() => setStep(1)} className="flex items-center justify-center gap-1 px-4 py-3 rounded-2xl border-2 border-gray-200 text-gray-600 font-semibold text-sm hover:border-[#9B6FD1]/40 transition-colors">
                    <ChevronLeft className="w-4 h-4" /> Back
                  </button>
                  <button
                    onClick={() => setStep(3)}
                    disabled={!shipping?.serviceable}
                    className={`flex-1 flex items-center justify-center gap-2 font-semibold text-base rounded-2xl py-3 transition-all ${shipping?.serviceable
                        ? "bg-[#9B6FD1] hover:bg-[#8a5fc0] active:scale-[0.98] text-white shadow-md shadow-purple-200"
                        : "bg-gray-100 text-gray-400 cursor-not-allowed"
                      }`}
                  >
                    Continue to Details
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              )}

              {/* Step 3 footer */}
              {step === 3 && (
                <div className="space-y-2">
                  {/* Validation error — shown when checkout detects stale price/stock */}
                  {cartValidationError && (
                    <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
                      <AlertCircle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                      <div className="flex flex-col gap-1">
                        <p className="text-xs text-amber-800 leading-snug">{cartValidationError}</p>
                        {/* Only show dismiss if the message is an info update (not a hard block) */}
                        {!cartValidationError.includes("removed") && (
                          <button
                            className="text-[11px] font-semibold text-amber-700 underline underline-offset-2 text-left"
                            onClick={() => setCartValidationError(null)}
                          >
                            Got it, proceed
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button onClick={() => { setStep(2); setCartValidationError(null); }} className="flex items-center justify-center gap-1 px-4 py-3 rounded-2xl border-2 border-gray-200 text-gray-600 font-semibold text-sm hover:border-[#9B6FD1]/40 transition-colors">
                      <ChevronLeft className="w-4 h-4" /> Back
                    </button>
                    <button
                      onClick={checkoutWhatsApp}
                      disabled={checkingOut || !canCheckout}
                      className={`flex-1 flex items-center justify-center gap-2 font-semibold text-base rounded-2xl py-3 transition-all duration-200 ${canCheckout
                          ? "bg-[#25D366] hover:bg-[#1ebe5d] active:scale-[0.98] text-white shadow-lg shadow-green-200"
                          : "bg-gray-100 text-gray-400 cursor-not-allowed"
                        }`}
                      data-testid="btn-checkout-whatsapp"
                    >
                      {checkingOut
                        ? <><Loader2 className="w-5 h-5 animate-spin" /> Saving…</>
                        : <><MessageCircle className="w-5 h-5" /> Order on WhatsApp</>
                      }
                    </button>
                  </div>
                  {!canCheckout && !checkingOut && (
                    <p className="text-center text-[11px] text-gray-400">
                      {belowMinOrder
                        ? `Minimum order is ₹${minOrderValue}`
                        : !customerComplete
                          ? "Fill in all your details to continue"
                          : "Check delivery availability first"}
                    </p>
                  )}
                </div>
              )}

            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
