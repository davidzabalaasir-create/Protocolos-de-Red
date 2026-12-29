import { useId, type ReactNode } from 'react'

export function Card({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  const id = useId()
  return (
    <section aria-labelledby={title ? id : undefined} className={`flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-panel p-4 ${className}`}>
      {title && (
        <h2 id={id} className="text-sm font-bold tracking-widest uppercase">
          {title}
        </h2>
      )}
      {children}
    </section>
  )
}

/** Data table that scrolls sideways inside itself on narrow screens. `mark`: highlighted rows. */
export function DataTable({ label, cols, rows, mark }: { label: string; cols: string[]; rows: ReactNode[][]; mark?: (i: number) => boolean }) {
  return (
    <div tabIndex={0} role="region" aria-label={label} className="overflow-x-auto rounded-md">
      <table className="w-full text-left text-sm">
        <thead className="text-[11px] tracking-wider text-muted uppercase">
          <tr className="border-b border-line">
            {cols.map((c) => (
              <th key={c} scope="col" className="px-2 py-2">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={`border-b border-line last:border-0 ${mark?.(i) ? 'bg-panel-2 font-bold' : ''}`}>
              {r.map((cell, j) => (
                <td key={j} className="px-2 py-2">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export const fieldLabel = 'text-[11px] font-bold tracking-wider uppercase'
export const control = 'min-h-11 rounded-md border border-line-strong bg-bg px-3'
