import { useState, useEffect, useRef } from "react";
import { Settings, Warehouse, Loader2, RefreshCw, CheckSquare, Square, MapPin, Plus, Trash2, ImageIcon, X, MessageCircle } from "lucide-react";
import { useSettings } from "../../hooks/useSettings";
import { LocalDeliveryZone, DEFAULT_WA_TEMPLATES } from "../../lib/settings";
import { uploadToStorage } from "./shared";

interface PickupLoc {
  id: number;
  name: string;
  city: string;
  state: string;
  pin_code: string;
  is_primary: boolean;
}

const EMPTY_ZONE: Omit<LocalDeliveryZone, "pincode"> = { charge: 0, days: 1, label: "Local Delivery" };

const INPUT = "w-full border border-gray-200 rounded-lg px-2.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/40 bg-white placeholder:text-gray-300";
const LABEL = "block text-[10px] font-semibold text-gray-400 uppercase tracking-wider mb-1";
const SECTION = "py-3 border-b border-gray-100 last:border-b-0";

export function SettingsTab() {
  const {
    codEnabled, setCodEnabled,
    minOrderValue, setMinOrderValue,
    minWithdrawal, setMinWithdrawal,
    defaultPickupPincodes, setDefaultPickupPincodes,
    setDefaultPickupLocation,
    localDeliveryZones, setLocalDeliveryZones,
    thankYouCardUrl, setThankYouCardUrl,
    referralCardUrl, setReferralCardUrl,
    waTplOutForDelivery, setWaTplOutForDelivery,
    waTplDispatched,    setWaTplDispatched,
    waTplDelayed,       setWaTplDelayed,
    waTplFeedback,      setWaTplFeedback,
    waTplThankYou,      setWaTplThankYou,
    downloadShowPrice,  setDownloadShowPrice,
    loading,
  } = useSettings();

  // ── Min order value ──────────────────────────────────────────
  const [minOrderInput, setMinOrderInput] = useState("");
  const [savingMin, setSavingMin] = useState(false);
  const [minSaved, setMinSaved] = useState(false);

  useEffect(() => {
    if (!loading) setMinOrderInput(minOrderValue === 0 ? "" : String(minOrderValue));
  }, [loading, minOrderValue]);

  const handleSaveMinOrder = async () => {
    const parsed = parseInt(minOrderInput, 10);
    const value = isNaN(parsed) || parsed < 0 ? 0 : parsed;
    setSavingMin(true);
    await setMinOrderValue(value);
    setSavingMin(false);
    setMinSaved(true);
    setTimeout(() => setMinSaved(false), 2000);
  };

  // ── Min withdrawal ────────────────────────────────────────────
  const [minWdInput,  setMinWdInput]  = useState("");
  const [savingWd,    setSavingWd]    = useState(false);
  const [wdSaved,     setWdSaved]     = useState(false);

  useEffect(() => {
    if (!loading) setMinWdInput(String(minWithdrawal));
  }, [loading, minWithdrawal]);

  const handleSaveMinWd = async () => {
    const parsed = parseInt(minWdInput, 10);
    const value = isNaN(parsed) || parsed < 1 ? 100 : parsed;
    setSavingWd(true);
    await setMinWithdrawal(value);
    setSavingWd(false);
    setWdSaved(true);
    setTimeout(() => setWdSaved(false), 2000);
  };

  // ── Pickup locations ─────────────────────────────────────────
  const [pickupLocations, setPickupLocations] = useState<PickupLoc[]>([]);
  const [pickupLoading, setPickupLoading] = useState(false);
  const [pickupError, setPickupError] = useState<string | null>(null);
  const [selectedPincodes, setSelectedPincodes] = useState<string[]>([]);
  const [savingPickup, setSavingPickup] = useState(false);
  const [pickupSaved, setPickupSaved] = useState(false);

  useEffect(() => {
    if (!loading) setSelectedPincodes(defaultPickupPincodes ?? []);
  }, [loading, defaultPickupPincodes]);

  const fetchPickupLocations = () => {
    setPickupLoading(true);
    setPickupError(null);
    fetch("/api/get-pickup-locations")
      .then((r) => r.json())
      .then((d: { locations?: PickupLoc[]; error?: string }) => {
        if (d.error) { setPickupError(d.error); return; }
        if (d.locations) setPickupLocations(d.locations);
      })
      .catch((e: Error) => setPickupError(e.message))
      .finally(() => setPickupLoading(false));
  };

  useEffect(() => {
    if (!loading) fetchPickupLocations();
  }, [loading]);

  const togglePincode = (pincode: string) => {
    setSelectedPincodes((prev) =>
      prev.includes(pincode) ? prev.filter((p) => p !== pincode) : [...prev, pincode]
    );
  };

  const handleSavePickup = async () => {
    setSavingPickup(true);
    const primary = pickupLocations.find((l) => selectedPincodes.includes(l.pin_code) && l.is_primary)
      ?? pickupLocations.find((l) => selectedPincodes.includes(l.pin_code));
    await Promise.all([
      setDefaultPickupPincodes(selectedPincodes),
      setDefaultPickupLocation(primary?.name ?? ""),
    ]);
    setSavingPickup(false);
    setPickupSaved(true);
    setTimeout(() => setPickupSaved(false), 2000);
  };

  // ── Local delivery zones ─────────────────────────────────────
  const [zones, setZones] = useState<LocalDeliveryZone[]>([]);
  const [savingZones, setSavingZones] = useState(false);
  const [zonesSaved, setZonesSaved] = useState(false);
  const [zoneError, setZoneError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading) setZones(localDeliveryZones ?? []);
  }, [loading, localDeliveryZones]);

  // ── Thank You Card ───────────────────────────────────────────
  const tyCardInputRef                    = useRef<HTMLInputElement>(null);
  const [tyCardUploading, setTyCardUploading] = useState(false);
  const [tyCardSaved,     setTyCardSaved]     = useState(false);
  const [tyCardError,     setTyCardError]     = useState<string | null>(null);
  const [tyCardPreview,   setTyCardPreview]   = useState<string | null>(null);

  useEffect(() => {
    if (!loading) setTyCardPreview(thankYouCardUrl ?? null);
  }, [loading, thankYouCardUrl]);

  const handleTyCardFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTyCardError(null);
    setTyCardUploading(true);
    try {
      const url = await uploadToStorage(file, "thank-you-card");
      setTyCardPreview(url);
      await setThankYouCardUrl(url);
      setTyCardSaved(true);
      setTimeout(() => setTyCardSaved(false), 2500);
    } catch (err) {
      setTyCardError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setTyCardUploading(false);
      if (tyCardInputRef.current) tyCardInputRef.current.value = "";
    }
  };

  const handleTyCardRemove = async () => {
    setTyCardPreview(null);
    await setThankYouCardUrl(null);
  };

  // ── Referral Card ─────────────────────────────────────────────
  const refCardInputRef                       = useRef<HTMLInputElement>(null);
  const [refCardUploading, setRefCardUploading] = useState(false);
  const [refCardSaved,     setRefCardSaved]     = useState(false);
  const [refCardError,     setRefCardError]     = useState<string | null>(null);
  const [refCardPreview,   setRefCardPreview]   = useState<string | null>(null);

  useEffect(() => {
    if (!loading) setRefCardPreview(referralCardUrl ?? null);
  }, [loading, referralCardUrl]);

  const handleRefCardFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRefCardError(null);
    setRefCardUploading(true);
    try {
      const url = await uploadToStorage(file, "referral-card");
      setRefCardPreview(url);
      await setReferralCardUrl(url);
      setRefCardSaved(true);
      setTimeout(() => setRefCardSaved(false), 2500);
    } catch (err) {
      setRefCardError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setRefCardUploading(false);
      if (refCardInputRef.current) refCardInputRef.current.value = "";
    }
  };

  const handleRefCardRemove = async () => {
    setRefCardPreview(null);
    await setReferralCardUrl(null);
  };

  // ── WhatsApp Templates ───────────────────────────────────────
  type WaTplKey = "out_for_delivery" | "dispatched" | "delayed" | "feedback" | "thank_you";
  const WA_TEMPLATES: { key: WaTplKey; label: string; emoji: string; value: string; setter: (t: string) => Promise<void> }[] = [
    { key: "out_for_delivery", label: "Out for Delivery",    emoji: "🚚", value: waTplOutForDelivery, setter: setWaTplOutForDelivery },
    { key: "dispatched",       label: "Order Dispatched",    emoji: "📦", value: waTplDispatched,     setter: setWaTplDispatched },
    { key: "delayed",          label: "Delivery Delayed",    emoji: "⏳", value: waTplDelayed,        setter: setWaTplDelayed },
    { key: "feedback",         label: "Feedback Request",    emoji: "🌟", value: waTplFeedback,       setter: setWaTplFeedback },
    { key: "thank_you",        label: "Thank You (Delivered)",emoji: "💜", value: waTplThankYou,      setter: setWaTplThankYou },
  ];
  const [waDrafts, setWaDrafts] = useState<Record<WaTplKey, string>>({
    out_for_delivery: "", dispatched: "", delayed: "", feedback: "", thank_you: "",
  });
  const [waSaving, setWaSaving]   = useState<WaTplKey | null>(null);
  const [waSaved,  setWaSaved]    = useState<WaTplKey | null>(null);
  const [waOpen,   setWaOpen]     = useState<WaTplKey | null>(null);

  useEffect(() => {
    if (!loading) {
      setWaDrafts({
        out_for_delivery: waTplOutForDelivery,
        dispatched:       waTplDispatched,
        delayed:          waTplDelayed,
        feedback:         waTplFeedback,
        thank_you:        waTplThankYou,
      });
    }
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSaveWaTpl = async (tpl: typeof WA_TEMPLATES[number]) => {
    setWaSaving(tpl.key);
    await tpl.setter(waDrafts[tpl.key]);
    setWaSaving(null);
    setWaSaved(tpl.key);
    setTimeout(() => setWaSaved(null), 2000);
  };

  const handleResetWaTpl = (key: WaTplKey) => {
    setWaDrafts((prev) => ({ ...prev, [key]: DEFAULT_WA_TEMPLATES[key] }));
  };

  const addZone = () => setZones((prev) => [...prev, { pincode: "", ...EMPTY_ZONE }]);  const removeZone = (idx: number) => setZones((prev) => prev.filter((_, i) => i !== idx));

  const updateZone = <K extends keyof LocalDeliveryZone>(idx: number, field: K, value: LocalDeliveryZone[K]) => {
    setZones((prev) => prev.map((z, i) => (i === idx ? { ...z, [field]: value } : z)));
  };

  const handleSaveZones = async () => {
    for (const z of zones) {
      if (!/^\d{6}$/.test(z.pincode.trim())) {
        setZoneError(`"${z.pincode}" is not a valid 6-digit pincode.`);
        return;
      }
    }
    const pincodes = zones.map((z) => z.pincode.trim());
    if (pincodes.some((p, i) => pincodes.indexOf(p) !== i)) {
      setZoneError("Duplicate pincodes found.");
      return;
    }
    setZoneError(null);
    setSavingZones(true);
    await setLocalDeliveryZones(zones.map((z) => ({ ...z, pincode: z.pincode.trim() })));
    setSavingZones(false);
    setZonesSaved(true);
    setTimeout(() => setZonesSaved(false), 2000);
  };

  const Toggle = ({ checked, onChange, disabled }: { checked: boolean; onChange: () => void; disabled?: boolean }) => (
    <button
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none disabled:opacity-50 ${checked ? "bg-emerald-500" : "bg-gray-300"}`}
      role="switch"
      aria-checked={checked}
    >
      <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${checked ? "translate-x-5" : "translate-x-0"}`} />
    </button>
  );

  const SaveBtn = ({ onClick, disabled, saving, saved, label = "Save" }: {
    onClick: () => void; disabled: boolean; saving: boolean; saved: boolean; label?: string;
  }) => (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all shrink-0 ${saved ? "bg-emerald-500 text-white" : "bg-[#9B6FD1] hover:bg-[#8a5fc0] text-white disabled:opacity-40"}`}
    >
      {saving ? "Saving…" : saved ? "Saved ✓" : label}
    </button>
  );

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">

      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
        <Settings className="w-4 h-4 text-[#9B6FD1]" />
        <h2 className="text-sm font-semibold text-gray-800">Store Settings</h2>
      </div>

      <div className="px-4 divide-y divide-gray-100">

        {/* ── COD ── */}
        <div className={`${SECTION} flex items-center justify-between gap-3`}>
          <div>
            <p className="text-sm font-semibold text-gray-800">Cash on Delivery</p>
            <p className="text-xs text-gray-400 mt-0.5">
              {codEnabled ? "Enabled — customers can choose COD at checkout." : "Disabled — online payment only."}
            </p>
          </div>
          <Toggle checked={codEnabled} onChange={() => setCodEnabled(!codEnabled)} disabled={loading} />
        </div>

        {/* ── Product image download — price banner ── */}
        <div className={`${SECTION} flex items-center justify-between gap-3`}>
          <div>
            <p className="text-sm font-semibold text-gray-800">Product Image Download — Price Tag</p>
            <p className="text-xs text-gray-400 mt-0.5">
              {downloadShowPrice
                ? "Price banner shown on downloaded images (₹price ONLY)."
                : "Images downloaded without price banner — clean product photo."}
            </p>
          </div>
          <Toggle
            checked={downloadShowPrice}
            onChange={() => setDownloadShowPrice(!downloadShowPrice)}
            disabled={loading}
          />
        </div>

        {/* ── Minimum order ── */}
        <div className={`${SECTION} space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-gray-800">Minimum Order Value</p>
              <p className="text-xs text-gray-400 mt-0.5">
                {minOrderValue > 0 ? `Min ₹${minOrderValue} required to checkout.` : "No minimum set."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">₹</span>
              <input
                type="number" min="0" step="1" placeholder="0"
                value={minOrderInput}
                onChange={(e) => setMinOrderInput(e.target.value)}
                disabled={loading}
                className={INPUT + " pl-6 disabled:opacity-50"}
              />
            </div>
            <SaveBtn onClick={handleSaveMinOrder} disabled={loading || savingMin} saving={savingMin} saved={minSaved} />
          </div>
        </div>

        {/* ── Min referral withdrawal ── */}
        <div className={`${SECTION} space-y-2`}>
          <div>
            <p className="text-sm font-semibold text-gray-800">Minimum Referral Withdrawal</p>
            <p className="text-xs text-gray-400 mt-0.5">
              Referrers must accumulate at least ₹{minWithdrawal} before requesting a payout.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">₹</span>
              <input
                type="number" min="1" step="1" placeholder="100"
                value={minWdInput}
                onChange={(e) => setMinWdInput(e.target.value)}
                disabled={loading}
                className={INPUT + " pl-6 disabled:opacity-50"}
              />
            </div>
            <SaveBtn onClick={handleSaveMinWd} disabled={loading || savingWd} saving={savingWd} saved={wdSaved} />
          </div>
        </div>

        {/* ── Pickup locations ── */}
        <div className={`${SECTION} space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Warehouse className="w-3.5 h-3.5 text-[#9B6FD1] shrink-0" />
              <p className="text-sm font-semibold text-gray-800">Pickup Locations</p>
              {pickupLoading && <Loader2 className="w-3 h-3 text-gray-400 animate-spin" />}
            </div>
            <button
              type="button" onClick={fetchPickupLocations} disabled={pickupLoading}
              title="Refresh from Shiprocket"
              className="p-1 rounded text-gray-400 hover:text-[#9B6FD1] transition-colors disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pickupLoading ? "animate-spin" : ""}`} />
            </button>
          </div>

          <p className="text-xs text-gray-400">
            {selectedPincodes.length > 0
              ? `${selectedPincodes.length} selected — cheapest rate shown to customers.`
              : "Select warehouses to use for shipping rate calculation."}
          </p>

          {pickupError && (
            <p className="text-xs text-red-500 bg-red-50 rounded-lg px-2.5 py-1.5">{pickupError}</p>
          )}

          {pickupLocations.length > 0 ? (
            <div className="space-y-1">
              {pickupLocations.map((loc) => {
                const isChecked = selectedPincodes.includes(loc.pin_code);
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => togglePincode(loc.pin_code)}
                    disabled={loading || pickupLoading}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left transition-all disabled:opacity-50 ${
                      isChecked ? "border-[#9B6FD1] bg-[#9B6FD1]/5" : "border-gray-200 bg-gray-50 hover:border-[#9B6FD1]/40"
                    }`}
                  >
                    {isChecked
                      ? <CheckSquare className="w-4 h-4 text-[#9B6FD1] shrink-0" />
                      : <Square className="w-4 h-4 text-gray-300 shrink-0" />
                    }
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-gray-800 truncate">
                        {loc.name}
                        {loc.is_primary && (
                          <span className="ml-1.5 text-[9px] font-bold text-[#9B6FD1] bg-[#9B6FD1]/10 px-1 py-0.5 rounded-full">Primary</span>
                        )}
                      </p>
                      <p className="text-[11px] text-gray-400 truncate">{loc.city}, {loc.state} · {loc.pin_code}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            !pickupLoading && (
              <p className="text-xs text-gray-400 py-1">No locations. Tap refresh to load from Shiprocket.</p>
            )
          )}

          <div className="flex items-center justify-between gap-2 pt-0.5">
            {selectedPincodes.length > 0 && (
              <p className="text-[11px] text-gray-400 truncate flex-1">
                {selectedPincodes.join(", ")}
              </p>
            )}
            <SaveBtn
              onClick={handleSavePickup}
              disabled={loading || savingPickup || selectedPincodes.length === 0}
              saving={savingPickup}
              saved={pickupSaved}
            />
          </div>

          {pickupLocations.length > 0 && (
            <p className="text-[11px] text-gray-400">{pickupLocations.length} location{pickupLocations.length !== 1 ? "s" : ""} from Shiprocket.</p>
          )}
        </div>

        {/* ── Local Delivery Zones ── */}
        <div className={`${SECTION} space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#9B6FD1] shrink-0" />
              <p className="text-sm font-semibold text-gray-800">Local Delivery Zones</p>
            </div>
            <button
              type="button" onClick={addZone} disabled={loading}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-[#9B6FD1] border border-[#9B6FD1]/30 hover:bg-[#9B6FD1]/10 transition-colors disabled:opacity-40"
            >
              <Plus className="w-3 h-3" /> Add
            </button>
          </div>

          <p className="text-xs text-gray-400">
            Pincodes you self-deliver. Bypasses Shiprocket with fixed charge &amp; date.
          </p>

          {zones.length > 0 ? (
            <div className="space-y-0 border border-gray-200 rounded-lg overflow-hidden">
              {/* Table header */}
              <div className="grid grid-cols-[1fr_52px_40px_auto] gap-0 bg-gray-50 border-b border-gray-200 px-2.5 py-1.5">
                <p className={LABEL + " mb-0"}>Pincode</p>
                <p className={LABEL + " mb-0"}>₹</p>
                <p className={LABEL + " mb-0"}>Days</p>
                <span className="w-7" />
              </div>
              {zones.map((zone, idx) => (
                <div key={idx} className="border-b border-gray-100 last:border-b-0">
                  {/* Main row */}
                  <div className="grid grid-cols-[1fr_52px_40px_auto] gap-1.5 items-center px-2.5 py-2">
                    <input
                      type="tel" inputMode="numeric" maxLength={6} placeholder="123456"
                      value={zone.pincode}
                      onChange={(e) => updateZone(idx, "pincode", e.target.value.replace(/\D/g, "").slice(0, 6))}
                      className="w-full border border-gray-200 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-[#9B6FD1]/40 bg-white font-mono placeholder:text-gray-300"
                    />
                    <input
                      type="number" min="0" step="1"
                      value={zone.charge}
                      onChange={(e) => updateZone(idx, "charge", Math.max(0, parseInt(e.target.value, 10) || 0))}
                      className="w-full border border-gray-200 rounded px-1.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-[#9B6FD1]/40 bg-white"
                    />
                    <input
                      type="number" min="0" step="1"
                      value={zone.days}
                      onChange={(e) => updateZone(idx, "days", Math.max(0, parseInt(e.target.value, 10) || 0))}
                      className="w-full border border-gray-200 rounded px-1.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-[#9B6FD1]/40 bg-white"
                    />
                    <button
                      type="button" onClick={() => removeZone(idx)}
                      className="w-7 h-7 flex items-center justify-center rounded text-gray-300 hover:text-red-400 hover:bg-red-50 transition-colors"
                      aria-label="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {/* Label sub-row */}
                  <div className="px-2.5 pb-2">
                    <input
                      type="text" placeholder="Label, e.g. Same-day Delivery"
                      value={zone.label}
                      onChange={(e) => updateZone(idx, "label", e.target.value)}
                      className="w-full border border-gray-200 rounded px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-[#9B6FD1]/40 bg-white placeholder:text-gray-300"
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !loading && (
              <p className="text-xs text-gray-400 py-1">No local zones. Click Add to create one.</p>
            )
          )}

          {zoneError && (
            <p className="text-xs text-red-500 bg-red-50 rounded-lg px-2.5 py-1.5">{zoneError}</p>
          )}

          {zones.length > 0 && (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <p className="text-[11px] text-gray-400 flex-1">Days = exact, no buffer added.</p>
              <SaveBtn
                onClick={handleSaveZones}
                disabled={loading || savingZones}
                saving={savingZones}
                saved={zonesSaved}
                label="Save Zones"
              />
            </div>
          )}
        </div>

        {/* ── Thank You Card ── */}
        <div className={`${SECTION} space-y-2`}>
          <div className="flex items-center gap-1.5">
            <ImageIcon className="w-3.5 h-3.5 text-[#9B6FD1] shrink-0" />
            <p className="text-sm font-semibold text-gray-800">Thank You Card</p>
          </div>
          <p className="text-xs text-gray-400">
            Upload your card image (PNG/JPG/WebP). The customer's name will be printed on it automatically when generating the 4×6 PDF.
          </p>

          {tyCardError && (
            <p className="text-xs text-red-500 bg-red-50 rounded-lg px-2.5 py-1.5">{tyCardError}</p>
          )}

          {tyCardPreview ? (
            <div className="relative inline-block">
              <img
                src={tyCardPreview}
                alt="Thank You Card preview"
                className="w-40 rounded-xl border border-[#9B6FD1]/20 shadow-sm object-contain"
              />
              <button
                onClick={handleTyCardRemove}
                className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center shadow transition-colors"
                title="Remove card"
              >
                <X className="w-3 h-3" />
              </button>
              {tyCardSaved && (
                <div className="absolute bottom-2 left-0 right-0 text-center">
                  <span className="text-[10px] font-semibold bg-emerald-500 text-white px-2 py-0.5 rounded-full">Saved ✓</span>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={() => tyCardInputRef.current?.click()}
              disabled={tyCardUploading || loading}
              className="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-dashed border-[#9B6FD1]/40 hover:border-[#9B6FD1] hover:bg-[#F3EEFB] text-[#9B6FD1] text-xs font-semibold transition-all disabled:opacity-50"
            >
              {tyCardUploading
                ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading…</>
                : <><ImageIcon className="w-3.5 h-3.5" /> Upload Card Image</>}
            </button>
          )}

          {tyCardPreview && !tyCardUploading && (
            <button
              onClick={() => tyCardInputRef.current?.click()}
              disabled={tyCardUploading || loading}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#9B6FD1]/30 text-[#9B6FD1] text-xs font-semibold hover:bg-[#F3EEFB] transition-colors disabled:opacity-50"
            >
              {tyCardUploading
                ? <><Loader2 className="w-3 h-3 animate-spin" /> Uploading…</>
                : <><RefreshCw className="w-3 h-3" /> Replace Image</>}
            </button>
          )}

          <input
            ref={tyCardInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleTyCardFile}
          />
        </div>

        {/* ── Referral Card Template ── */}
        <div className={`${SECTION} space-y-2`}>
          <div className="flex items-center gap-1.5">
            <ImageIcon className="w-3.5 h-3.5 text-[#9B6FD1] shrink-0" />
            <p className="text-sm font-semibold text-gray-800">Referral Card Template</p>
          </div>
          <p className="text-xs text-gray-400">
            Upload your referral card template (PNG/JPG/WebP). The QR code and referral link will be overlaid automatically when generating the card.
          </p>

          {refCardError && (
            <p className="text-xs text-red-500 bg-red-50 rounded-lg px-2.5 py-1.5">{refCardError}</p>
          )}

          {refCardPreview ? (
            <div className="relative inline-block">
              <img
                src={refCardPreview}
                alt="Referral Card preview"
                className="w-40 rounded-xl border border-[#9B6FD1]/20 shadow-sm object-contain"
              />
              <button
                onClick={handleRefCardRemove}
                className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center shadow transition-colors"
                title="Remove card"
              >
                <X className="w-3 h-3" />
              </button>
              {refCardSaved && (
                <div className="absolute bottom-2 left-0 right-0 text-center">
                  <span className="text-[10px] font-semibold bg-emerald-500 text-white px-2 py-0.5 rounded-full">Saved ✓</span>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={() => refCardInputRef.current?.click()}
              disabled={refCardUploading || loading}
              className="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-dashed border-[#9B6FD1]/40 hover:border-[#9B6FD1] hover:bg-[#F3EEFB] text-[#9B6FD1] text-xs font-semibold transition-all disabled:opacity-50"
            >
              {refCardUploading
                ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading…</>
                : <><ImageIcon className="w-3.5 h-3.5" /> Upload Referral Card Template</>}
            </button>
          )}

          {refCardPreview && !refCardUploading && (
            <button
              onClick={() => refCardInputRef.current?.click()}
              disabled={refCardUploading || loading}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#9B6FD1]/30 text-[#9B6FD1] text-xs font-semibold hover:bg-[#F3EEFB] transition-colors disabled:opacity-50"
            >
              {refCardUploading
                ? <><Loader2 className="w-3 h-3 animate-spin" /> Uploading…</>
                : <><RefreshCw className="w-3 h-3" /> Replace Image</>}
            </button>
          )}

          <input
            ref={refCardInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleRefCardFile}
          />
        </div>

        {/* ── WhatsApp Message Templates ── */}
        <div className={`${SECTION} space-y-3`}>
          <div className="flex items-center gap-1.5">
            <MessageCircle className="w-3.5 h-3.5 text-green-500 shrink-0" />
            <p className="text-sm font-semibold text-gray-800">WhatsApp Message Templates</p>
          </div>
          <p className="text-xs text-gray-400">
            Customise the pre-defined messages sent to customers via WhatsApp. Use placeholders:{" "}
            <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px] text-gray-600">{"{name}"}</code>{" "}
            <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px] text-gray-600">{"{awb}"}</code>{" "}
            <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px] text-gray-600">{"{courier}"}</code>{" "}
            <code className="bg-gray-100 px-1 py-0.5 rounded text-[11px] text-gray-600">{"{trackUrl}"}</code>
          </p>

          <div className="space-y-2">
            {WA_TEMPLATES.map((tpl) => {
              const isOpen = waOpen === tpl.key;
              return (
                <div key={tpl.key} className="border border-gray-200 rounded-xl overflow-hidden">
                  {/* Accordion header */}
                  <button
                    type="button"
                    onClick={() => setWaOpen(isOpen ? null : tpl.key)}
                    className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-gray-50 transition-colors"
                  >
                    <span className="text-xs font-semibold text-gray-700">{tpl.emoji} {tpl.label}</span>
                    <span className={`text-gray-400 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}>
                      <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                    </span>
                  </button>

                  {/* Accordion body */}
                  {isOpen && (
                    <div className="border-t border-gray-100 px-3 pt-2.5 pb-3 space-y-2 bg-gray-50">
                      <textarea
                        rows={8}
                        disabled={loading}
                        value={waDrafts[tpl.key]}
                        onChange={(e) => setWaDrafts((prev) => ({ ...prev, [tpl.key]: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-2.5 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/40 bg-white resize-y placeholder:text-gray-300 disabled:opacity-50"
                        placeholder="Type your message…"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleResetWaTpl(tpl.key)}
                          disabled={loading}
                          className="text-[11px] text-gray-400 hover:text-gray-600 underline underline-offset-2 transition-colors disabled:opacity-40"
                        >
                          Reset to default
                        </button>
                        <div className="ml-auto">
                          <SaveBtn
                            onClick={() => handleSaveWaTpl(tpl)}
                            disabled={loading || waSaving === tpl.key}
                            saving={waSaving === tpl.key}
                            saved={waSaved === tpl.key}
                            label="Save"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

      </div>

      <p className="text-[11px] text-gray-400 text-center px-4 py-2.5">Changes apply immediately for all customers.</p>
    </div>
  );
}
