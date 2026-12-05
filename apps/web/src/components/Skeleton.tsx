function ShimmerBlock({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-2xl border border-white/10 bg-white/5 ${className}`}
    />
  );
}

export function PageSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-5 py-2">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2 flex-1">
          <ShimmerBlock className="h-7 w-48 rounded-xl" />
          <ShimmerBlock className="h-4 w-72 max-w-full rounded-lg" />
        </div>
        <ShimmerBlock className="h-10 w-28 rounded-xl shrink-0" />
      </div>
      <ShimmerBlock className="h-36 w-full rounded-3xl" />
      <div className="grid gap-4 sm:grid-cols-2">
        <ShimmerBlock className="h-32 w-full rounded-3xl" />
        <ShimmerBlock className="h-32 w-full rounded-3xl" />
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-6">
      <div className="space-y-2">
        <ShimmerBlock className="h-8 w-56 rounded-xl" />
        <ShimmerBlock className="h-4 w-80 max-w-full rounded-lg" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ShimmerBlock className="h-24 w-full rounded-3xl" />
        <ShimmerBlock className="h-24 w-full rounded-3xl" />
      </div>

      <div className="space-y-3">
        <ShimmerBlock className="h-5 w-40 rounded-lg" />
        <div className="grid gap-4 sm:grid-cols-2">
          <ShimmerBlock className="h-40 w-full rounded-3xl" />
          <ShimmerBlock className="h-40 w-full rounded-3xl" />
          <ShimmerBlock className="h-40 w-full rounded-3xl" />
          <ShimmerBlock className="h-40 w-full rounded-3xl" />
        </div>
      </div>
    </div>
  );
}

export function GroupSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-5">
      <ShimmerBlock className="h-5 w-36 rounded-lg" />
      <ShimmerBlock className="h-44 w-full rounded-3xl" />

      <div className="flex gap-2 overflow-hidden">
        <ShimmerBlock className="h-10 w-28 shrink-0 rounded-xl" />
        <ShimmerBlock className="h-10 w-28 shrink-0 rounded-xl" />
        <ShimmerBlock className="h-10 w-28 shrink-0 rounded-xl" />
        <ShimmerBlock className="h-10 w-24 shrink-0 rounded-xl" />
      </div>

      <div className="space-y-3">
        <ShimmerBlock className="h-20 w-full rounded-2xl" />
        <ShimmerBlock className="h-20 w-full rounded-2xl" />
        <ShimmerBlock className="h-20 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export function WishlistSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-4">
      <ShimmerBlock className="h-40 w-full rounded-3xl" />
      <div className="grid gap-3 sm:grid-cols-2">
        <ShimmerBlock className="h-28 w-full rounded-2xl" />
        <ShimmerBlock className="h-28 w-full rounded-2xl" />
      </div>
      <ShimmerBlock className="h-48 w-full rounded-3xl" />
    </div>
  );
}

export function ChatSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-3 p-2">
      <div className="flex justify-start">
        <ShimmerBlock className="h-14 w-3/4 max-w-xs rounded-2xl" />
      </div>
      <div className="flex justify-end">
        <ShimmerBlock className="h-12 w-2/3 max-w-xs rounded-2xl" />
      </div>
      <div className="flex justify-start">
        <ShimmerBlock className="h-16 w-4/5 max-w-sm rounded-2xl" />
      </div>
      <div className="flex justify-end">
        <ShimmerBlock className="h-10 w-1/2 max-w-[200px] rounded-2xl" />
      </div>
    </div>
  );
}

export function NotificationsSkeleton() {
  return (
    <div role="status" aria-busy="true" className="mx-auto max-w-2xl space-y-3">
      <div className="flex items-center justify-between">
        <ShimmerBlock className="h-7 w-40 rounded-xl" />
        <ShimmerBlock className="h-8 w-28 rounded-xl" />
      </div>
      <ShimmerBlock className="h-20 w-full rounded-2xl" />
      <ShimmerBlock className="h-20 w-full rounded-2xl" />
      <ShimmerBlock className="h-20 w-full rounded-2xl" />
      <ShimmerBlock className="h-20 w-full rounded-2xl" />
    </div>
  );
}
