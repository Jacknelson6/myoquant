export default function Loading() {
  return (
    <div className="px-4 pb-4 pt-6 animate-pulse">
      <div className="h-8 w-48 bg-surface rounded-lg mb-6" />
      <div className="glass-card rounded-2xl p-5 mb-4 h-32" />
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="glass-card rounded-2xl p-4 h-24" />
        <div className="glass-card rounded-2xl p-4 h-24" />
      </div>
      <div className="glass-card rounded-2xl p-5 h-24" />
    </div>
  );
}
