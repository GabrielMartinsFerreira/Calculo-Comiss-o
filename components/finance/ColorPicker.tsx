"use client";
import { Label } from "@/components/ui/label";
import { PALETTE } from "@/lib/finance";
import { cn } from "@/lib/utils";

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-zinc-400">Cor</Label>
      <div className="flex flex-wrap gap-1.5">
        {PALETTE.map((c) => (
          <button key={c} type="button" onClick={() => onChange(c)} aria-label={`Cor ${c}`}
            className={cn("h-6 w-6 rounded-full border-2 transition-transform", value === c ? "scale-110 border-white" : "border-transparent")}
            style={{ backgroundColor: c }} />
        ))}
      </div>
    </div>
  );
}
