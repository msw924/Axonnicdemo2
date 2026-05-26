import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { Database, FileAudio, Search } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

type Recording = {
  id: string;
  filename: string;
  fileFormat: string;
  sampleRateHz: number | null;
  channelCount: number | null;
  totalSamples: number | null;
  trialId: string | null;
  uploadedAt: string;
};

export function RecordingsPage() {
  const navigate = useNavigate();
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(api("/api/recordings"))
      .then((r) => r.json())
      .then((data) => {
        setRecordings(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const filtered = recordings.filter((r) =>
    r.filename.toLowerCase().includes(search.toLowerCase()) ||
    (r.trialId && r.trialId.toLowerCase().includes(search.toLowerCase()))
  );

  const formatBadge = (format: string) => {
    const colors: Record<string, string> = {
      sig: "bg-blue-500/10 text-blue-400 border-blue-500/20",
      npy: "bg-purple-500/10 text-purple-400 border-purple-500/20",
      csv: "bg-green-500/10 text-green-400 border-green-500/20",
    };
    return colors[format] ?? "bg-muted text-muted-foreground";
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      <PageHeader
        title="Recordings"
        description="Browse and manage EMG recording sessions"
      />

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard icon={Database} label="Total Recordings" value={recordings.length} />
        <StatCard
          icon={FileAudio}
          label="Formats"
          value={[...new Set(recordings.map((r) => r.fileFormat.toUpperCase()))].join(", ") || "---"}
        />
        <StatCard
          icon={Database}
          label="Trials"
          value={new Set(recordings.filter((r) => r.trialId).map((r) => r.trialId)).size}
        />
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search recordings..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-muted-foreground">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-muted-foreground">
          <div className="text-center">
            <Database className="h-10 w-10 mx-auto mb-2 opacity-30" />
            <p className="text-sm">No recordings found</p>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-border/50 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border/50 bg-muted/30">
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Filename</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Format</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">Channels</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">Samples</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden lg:table-cell">Trial</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden lg:table-cell">Date</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((rec) => (
                <tr
                  key={rec.id}
                  onClick={() => navigate(`/app/recordings/${rec.id}`)}
                  className="border-b border-border/30 hover:bg-muted/20 cursor-pointer transition-colors"
                >
                  <td className="px-4 py-3 font-mono text-xs truncate max-w-[300px]">{rec.filename}</td>
                  <td className="px-4 py-3">
                    <Badge variant="outline" className={formatBadge(rec.fileFormat)}>
                      {rec.fileFormat.toUpperCase()}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 tabular-nums hidden md:table-cell">{rec.channelCount ?? "---"}</td>
                  <td className="px-4 py-3 tabular-nums hidden md:table-cell">
                    {rec.totalSamples ? rec.totalSamples.toLocaleString() : "---"}
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell">
                    {rec.trialId ? (
                      <span className="text-xs text-muted-foreground">{rec.trialId}</span>
                    ) : "---"}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground hidden lg:table-cell">
                    {new Date(rec.uploadedAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
