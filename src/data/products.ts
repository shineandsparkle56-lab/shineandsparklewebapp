export interface ProductVariant {
  id: string;
  label: string;
  images: string[];
  stock: number;
  price?: number;
  color?: string;   // hex color for the swatch dot e.g. "#C9A96E" (Gold), "#C0C0C0" (Silver)
  sizes?: string[]; // available sizes for THIS variant e.g. ["S","M","L"] or ["2.4","2.6"]
}

/** Convenience getter — first image of the variant (used as swatch/cover) */
export function variantCover(v: ProductVariant): string {
  return v.images?.[0] ?? "";
}

export interface Product {
  id: number;
  name: string;
  category: string; // dynamic — stored in Supabase categories table
  price: number;
  originalPrice: number;
  discount: number;
  image: string;
  images: string[];
  description: string;
  stock: number;           // used when variants is empty; otherwise sum of variant stocks
  shipping_credit: number; // ₹ discount applied to shipping per unit in cart (0 = no credit)
  wholesale_price: number; // admin-only cost price — never shown to customers
  client_wholesale_price: number; // wholesale price offered to wholesale customers
  variants: ProductVariant[]; // [] means no variants — product works as before
  base_variant_label?: string; // label for the implicit "base" option when variants exist, e.g. "Gold"
  base_variant_color?: string; // hex swatch color for the base option, e.g. "#C9A96E" (Gold)
  tags: string[];          // festival / collection tags e.g. ["navratri", "diwali"]
  sizes: string[];         // available sizes e.g. ["2.4", "2.6", "2.8"] for bangles
  created_at?: string;     // ISO timestamp — used to show "New" badge
  is_hidden?: boolean;     // when true the product is hidden from the customer-facing grid
  hsn_code?: string;       // HSN code for GST invoice (e.g. "7113" for jewellery)
  gst_rate?: number;       // GST % for this product (e.g. 3). Falls back to business default.
}
