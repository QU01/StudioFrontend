export function ComparisonEmpty({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center px-6 text-center">
      <p className="text-[12px] leading-snug text-ink-dim">{message}</p>
    </div>
  );
}
