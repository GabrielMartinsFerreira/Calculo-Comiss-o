"use client";
import {
  Home, ShoppingCart, Utensils, Car, HeartPulse, Receipt, Repeat, CreditCard, Gamepad2,
  GraduationCap, ShoppingBag, Layers, Tag, Briefcase, Laptop, Gift, TrendingUp, Handshake,
  PiggyBank, Plane, Dog, Baby, Shirt, Wrench, Zap, Smartphone, Fuel, Coffee, Dumbbell, Wallet,
  Landmark, Sparkles, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Category, Kind } from "@/lib/finance";

/** Ícones disponíveis para categorias/metas (chave guardada no banco). */
export const ICONS: Record<string, LucideIcon> = {
  "home": Home, "shopping-cart": ShoppingCart, "utensils": Utensils, "car": Car,
  "heart-pulse": HeartPulse, "receipt": Receipt, "repeat": Repeat, "credit-card": CreditCard,
  "gamepad": Gamepad2, "graduation-cap": GraduationCap, "shopping-bag": ShoppingBag,
  "layers": Layers, "tag": Tag, "briefcase": Briefcase, "laptop": Laptop, "gift": Gift,
  "trending-up": TrendingUp, "handshake": Handshake, "piggy-bank": PiggyBank, "plane": Plane,
  "dog": Dog, "baby": Baby, "shirt": Shirt, "wrench": Wrench, "zap": Zap, "smartphone": Smartphone,
  "fuel": Fuel, "coffee": Coffee, "dumbbell": Dumbbell, "wallet": Wallet, "landmark": Landmark,
  "sparkles": Sparkles,
};

export const ICON_KEYS = Object.keys(ICONS);

export function findCategory(categories: Category[], kind: Kind, name: string): Category | undefined {
  return categories.find((c) => c.kind === kind && c.name === name);
}

/** Bolinha com ícone na cor da categoria. */
export function CategoryBadge({
  categories, kind, name, size = "md", className,
}: {
  categories: Category[];
  kind: Kind;
  name: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const cat = findCategory(categories, kind, name);
  const color = cat?.color ?? "#71717a";
  const Icon = ICONS[cat?.icon ?? "tag"] ?? Tag;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg border",
        size === "sm" ? "h-6 w-6" : "h-8 w-8",
        className
      )}
      style={{ color, borderColor: `${color}40`, backgroundColor: `${color}14` }}
      title={name}
    >
      <Icon className={size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5"} />
    </span>
  );
}

export function IconGlyph({ icon, className }: { icon: string; className?: string }) {
  const Icon = ICONS[icon] ?? Tag;
  return <Icon className={className} />;
}
