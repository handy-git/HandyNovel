export function MetricItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 truncate text-lg leading-6 font-medium tabular-nums">
        {value}
      </div>
    </div>
  )
}
