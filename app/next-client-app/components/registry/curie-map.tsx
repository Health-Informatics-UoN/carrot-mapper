/** A mapping set's SSSOM curie_map as prefix/namespace rows; nothing if empty. */
export function CurieMap({
  curieMap = {},
}: {
  curieMap?: Record<string, string>;
}) {
  const curies = Object.entries(curieMap).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  if (curies.length === 0) return null;

  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">CURIE map</p>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 font-mono text-sm">
        {curies.map(([prefix, namespace]) => (
          <div key={prefix} className="contents">
            <dt className="text-foreground">{prefix}</dt>
            <dd className="break-all text-muted-foreground">{namespace}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
