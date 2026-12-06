import { useState } from "react";
import { KyrgyzstanMap } from "@/components/battle/KyrgyzstanMap";
import type { BattleRegionCode } from "@/lib/battleMap";

/*
 * The dev-only page of the battle map (/dev/battle-map, /en/…, /ky/…;
 * docs/battle-map.md, «Витрина»): the map with fills light and dark, labels,
 * a highlighted region and the choice, and the same map as a picture, for e2e/battle-map.spec.ts and for
 * looking at it. The routes answer 404 outside the dev server.
 */
export function BattleMapShowcase() {
  const [selected, setSelected] = useState<BattleRegionCode | undefined>();
  return (
    <main className="mx-auto w-full max-w-[1200px] px-4 py-6">
      <h1 className="mb-4 text-xl font-bold">KyrgyzstanMap</h1>
      <KyrgyzstanMap
        fills={{
          issyk_kul: "var(--color-primary)",
          bishkek: "var(--color-rating)",
          naryn: "var(--color-accent)",
          osh: "var(--color-warning)",
          talas: "var(--color-muted)",
        }}
        labels={{ issyk_kul: "12 840", naryn: "640", bishkek: "11 920", batken: "2" }}
        highlight="naryn"
        selected={selected}
        onSelect={setSelected}
      />
      <p className="mt-4 text-sm">
        selected: <output data-testid="battle-map-selected">{selected ?? ""}</output>
      </p>
      <h2 className="mt-8 mb-2 text-lg font-bold">Static (no onSelect)</h2>
      <KyrgyzstanMap labels={{ naryn: "640" }} />
    </main>
  );
}
