import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { cn } from "@/lib/utils";

/*
 * The site's line chart over time (docs/funnel.md, «График»): weeks in the
 * admin funnel (/admin/funnel), days in an organizer's tour statistics later.
 *
 * One y-axis: series of very different sizes (views and bookings) go into two
 * charts side by side, never onto a second scale. Up to three series; their
 * colors are fixed by slot (CHART_COLORS) and checked for colour-blind
 * readers on the light card surface. A hidden table repeats the numbers for
 * screen readers.
 */

/** Series colors by slot: teal (the site's accent), orange, violet. */
export const CHART_COLORS = ["#00909c", "#e8682a", "#6a4ce2"] as const;

export type TrendSeries<K extends string> = {
  key: K;
  label: string;
};

export type TrendPoint<K extends string> = {
  /** The tick under the axis: «1 июн». */
  x: string;
  /** The tooltip's title: «Неделя с 1 июня»; the tick when not given. */
  tip?: string;
} & Record<K, number>;

const ru = new Intl.NumberFormat("ru-RU");

export function TrendChart<K extends string>({
  title,
  series,
  data,
  className,
  formatValue = (n) => ru.format(n),
  testId,
}: {
  /** The chart's name: its heading and the hidden table's caption. */
  title: string;
  /** One to three series; the first gets the first color. */
  series: readonly TrendSeries<K>[];
  data: readonly TrendPoint<K>[];
  className?: string;
  formatValue?: (n: number) => string;
  testId?: string;
}) {
  const shown = series.slice(0, CHART_COLORS.length);
  const config: ChartConfig = {};
  shown.forEach((s, i) => {
    config[s.key] = { label: s.label, color: CHART_COLORS[i] ?? CHART_COLORS[0] };
  });
  return (
    <figure
      className={cn(
        "rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]",
        className,
      )}
      data-testid={testId}
    >
      <figcaption className="mb-2 text-[14px] font-semibold text-foreground">{title}</figcaption>
      <ChartContainer config={config} className="aspect-auto h-[220px] w-full" aria-hidden="true">
        <LineChart data={[...data]} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="0" />
          <XAxis dataKey="x" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
          <YAxis
            width={44}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            tickFormatter={(n: number) => formatValue(n)}
          />
          <ChartTooltip
            cursor
            content={
              <ChartTooltipContent
                indicator="line"
                labelFormatter={(value, payload) => {
                  const point = payload?.[0]?.payload as TrendPoint<K> | undefined;
                  return point?.tip ?? String(value);
                }}
              />
            }
          />
          {shown.length > 1 ? <ChartLegend content={<ChartLegendContent />} /> : null}
          {shown.map((s) => (
            <Line
              key={s.key}
              dataKey={s.key}
              type="linear"
              stroke={`var(--color-${s.key})`}
              strokeWidth={2}
              dot={{ r: 3, strokeWidth: 0, fill: `var(--color-${s.key})` }}
              activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
      {/* A table ignores the 1px width of sr-only: the wrapper keeps it off the page's width. */}
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">—</th>
              {shown.map((s) => (
                <th key={s.key} scope="col">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((p) => (
              <tr key={p.x}>
                <th scope="row">{p.tip ?? p.x}</th>
                {shown.map((s) => (
                  <td key={s.key}>{formatValue(p[s.key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
