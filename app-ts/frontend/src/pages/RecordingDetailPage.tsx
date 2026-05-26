import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { api } from "@/lib/api";
import { ChevronLeft, FileAudio } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type RecordingDetail = {
  id: string;
  filename: string;
  fileFormat: string;
  sampleRateHz: number | null;
  channelCount: number | null;
  totalSamples: number | null;
  trialId: string | null;
  uploadedAt: string;
};

export function RecordingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [recording, setRecording] = useState<RecordingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    fetch(api(`/api/recordings/${id}`))
      .then((r) => {
        if (!r.ok) throw new Error("Recording not found");
        return r.json();
      })
      .then((data) => { setRecording(data); setLoading(false); })
      .catch((err) => { setError(err.message); setLoading(false); });
  }, [id]);

  if (loading) {
    return <div className="flex-1 flex items-center justify-center text-muted-foreground">Loading...</div>;
  }

  if (error || !recording) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-4">
        <p>{error ?? "Recording not found"}</p>
        <Button variant="outline" asChild>
          <Link to="/app/recordings"><ChevronLeft className="h-4 w-4 mr-1" />Back to recordings</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/app/recordings" className="hover:text-foreground transition-colors">Recordings</Link>
        <span>/</span>
        <span className="text-foreground">{recording.filename}</span>
      </div>

      <PageHeader
        title={recording.filename}
        description={`${recording.channelCount ?? "?"} channels | ${recording.totalSamples?.toLocaleString() ?? "?"} samples | ${recording.sampleRateHz ? `${recording.sampleRateHz} Hz` : "Unknown rate"}`}
        actions={
          <Badge variant="outline" className="text-xs">
            {recording.fileFormat.toUpperCase()}
          </Badge>
        }
      />

      {/* Waveform display placeholder - will integrate StackedChannelCharts in Phase 4 */}
      <div className="flex-1 rounded-lg border border-border/40 bg-muted/50 min-h-[400px] flex items-center justify-center">
        <div className="text-center text-muted-foreground/50">
          <FileAudio className="h-12 w-12 mx-auto mb-3 opacity-30" />
          <p className="text-sm">Recording waveform viewer</p>
          <p className="text-xs mt-1">Full chart integration coming in Phase 4</p>
          <p className="text-xs mt-1">
            Use <Link to="/app/label" className="text-primary hover:underline">Label page</Link> for full functionality meanwhile
          </p>
        </div>
      </div>
    </div>
  );
}
