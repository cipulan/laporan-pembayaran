import { useEffect, useState, type ReactNode } from 'react';
import { Activity, Database, Server, Settings, CheckCircle2, XCircle } from 'lucide-react';

export default function App() {
  const [status, setStatus] = useState<any>(null);

  useEffect(() => {
    fetch('/api/status')
      .then(res => res.json())
      .then(data => setStatus(data))
      .catch(err => console.error(err));
  }, []);

  return (
    <div className="min-h-screen flex flex-col p-6 gap-6 font-sans">
      <header className="flex items-center justify-between border-b border-glass pb-6 max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-cyan-500/10 border border-cyan-500/50 flex items-center justify-center rounded-lg glow-cyan">
            <Server className="w-6 h-6 text-cyan-400" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tighter uppercase">SchoolFee WA Bot Dashboard</h1>
            <p className="text-xs text-slate-500 font-medium tracking-widest uppercase">Architecture V3.0 • BullMQ + Redis + Gemini</p>
          </div>
        </div>
        
        <div className="flex gap-6 items-center font-mono hidden md:flex">
          <div className="flex items-center gap-2 px-3 py-1 bg-emerald-500/10 border border-emerald-500/30 rounded text-emerald-400 text-xs">
            <div className="w-2 h-2 rounded-full bg-emerald-500 status-pulse"></div> UPTIME: 99.98%
          </div>
          <div className="flex items-center gap-2 px-3 py-1 bg-cyan-500/10 border border-cyan-500/30 rounded text-cyan-400 text-xs">
             <Activity className="w-3 h-3" /> NODES: 04
          </div>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-6 max-w-6xl w-full mx-auto">
        <aside className="col-span-1 md:col-span-4 flex flex-col gap-6">
          <div className="bg-panel border border-glass rounded-xl p-5 flex flex-col gap-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">System Status</h3>
            <StatusCard 
              title="Redis & BullMQ" 
              active={status?.redis_configured} 
              icon={<Database className="w-4 h-4" />} 
            />
            <StatusCard 
              title="WAHA API" 
              active={status?.waha_configured} 
              icon={<Activity className="w-4 h-4" />} 
            />
            <StatusCard 
              title="Gemini AI" 
              active={status?.gemini_configured} 
              icon={<Settings className="w-4 h-4" />} 
            />
          </div>

          <div className="bg-cyan-600 rounded-xl p-5 flex flex-col justify-between overflow-hidden relative">
            <div className="absolute -right-4 -bottom-4 opacity-20">
              <Server className="w-24 h-24 text-white" />
            </div>
            <div className="relative z-10">
              <div className="text-[10px] font-bold text-white/70 uppercase tracking-widest">System Load</div>
              <div className="text-3xl font-black text-white font-mono">12.4ms</div>
              <div className="text-xs text-white/80">Avg processing time</div>
            </div>
            <button className="relative z-10 w-full bg-white text-cyan-600 font-bold py-2 rounded-lg text-xs uppercase tracking-tighter mt-4 cursor-pointer hover:bg-slate-100 transition-colors">View Node Logs</button>
          </div>
        </aside>

        <section className="col-span-1 md:col-span-8 flex flex-col gap-6">
          <div className="bg-panel border border-glass rounded-xl p-6 flex flex-col h-full">
            <h2 className="text-xs font-bold text-slate-400 mb-4 uppercase tracking-widest border-b border-glass pb-4">System Architecture</h2>
            <div className="space-y-4 text-sm text-slate-400 font-mono flex-1">
              <div className="p-4 rounded-lg bg-white/5 border border-white/10 flex flex-col gap-2">
                <span className="text-cyan-400 font-bold tracking-widest text-[10px] uppercase">Producer (Express.js)</span>
                <p className="text-xs leading-relaxed">Receives webhooks from WAHA at <code className="text-emerald-400 bg-emerald-500/10 px-1 rounded">/api/webhook/waha</code>. Checks Google Sheets whitelist. Uses Gemini AI to extract entities.</p>
              </div>
              <div className="p-4 rounded-lg bg-white/5 border border-white/10 flex flex-col gap-2">
                <span className="text-cyan-400 font-bold tracking-widest text-[10px] uppercase">State Management (Redis)</span>
                <p className="text-xs leading-relaxed">Keeps track of user session to ask follow-up questions if data is missing. TTL is 1 hour.</p>
              </div>
              <div className="p-4 rounded-lg bg-white/5 border border-white/10 flex flex-col gap-2">
                <span className="text-cyan-400 font-bold tracking-widest text-[10px] uppercase">Worker (BullMQ)</span>
                <p className="text-xs leading-relaxed">Processes background jobs safely. Uploads media to Drive, writes to Sheets, creates PDFs using PDFKit, and uploads receipts to Backblaze B2.</p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="h-12 border-t border-glass flex items-center justify-between px-2 max-w-6xl w-full mx-auto mt-auto">
        <div className="flex gap-8 text-[10px] font-bold text-slate-600 uppercase tracking-widest">
          <span>CPU: 4%</span>
          <span>MEM: 128MB / 512MB</span>
          <span>LATENCY: 14MS</span>
        </div>
        <div className="text-[10px] text-slate-600 font-mono">
          ARCH_V3_REDIS_SYNC_MODE
        </div>
      </footer>
    </div>
  );
}

function StatusCard({ title, active, icon }: { title: string, active?: boolean, icon: ReactNode }) {
  return (
    <div className="flex items-center justify-between p-3 rounded bg-white/5 border border-white/5">
      <div className="flex items-center space-x-3">
        <div className="text-cyan-400">{icon}</div>
        <span className="text-sm font-medium text-slate-200">{title}</span>
      </div>
      <div>
        {active === true ? (
          <span className="text-[10px] font-mono text-emerald-400 font-bold tracking-widest bg-emerald-500/10 px-2 py-1 rounded">ONLINE</span>
        ) : active === false ? (
          <span className="text-[10px] font-mono text-red-400 font-bold tracking-widest bg-red-500/10 px-2 py-1 rounded">OFFLINE</span>
        ) : (
          <span className="text-[10px] font-mono text-amber-400 font-bold tracking-widest bg-amber-500/10 px-2 py-1 rounded">PENDING</span>
        )}
      </div>
    </div>
  );
}
