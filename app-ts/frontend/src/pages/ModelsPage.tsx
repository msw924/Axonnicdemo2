import { useEffect, useState } from "react";
import { Brain, CheckCircle, Cloud, HardDrive, Loader2, ExternalLink, ChevronDown, ChevronUp, Save } from "lucide-react";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

type ArtifactMeta = {
  classes?: string[];
  best_model?: string;
  feature_set?: string;
  n_features?: number;
  num_channels?: number;
  window_samples?: number;
  trained_at?: string;
};

type Artifact = {
  id: string;
  dir: string;
  hasOnnx: boolean;
  hasMeta: boolean;
  meta: ArtifactMeta | null;
};

type ActiveModel = {
  artifact_dir?: string;
  onnx_path?: string;
  meta_path?: string;
  activated_at?: string;
};

type ModelsResponse = {
  artifacts: Artifact[];
  active: ActiveModel | null;
};

type InferenceMode = "cloud" | "local";

const CLOUD_PROVIDERS = [
  {
    id: "aws-healthlake",
    name: "AWS HealthLake",
    description: "HIPAA-eligible ML inference via Amazon SageMaker endpoints",
    status: "available" as const,
    badge: "HIPAA",
    consoleUrl: "https://console.aws.amazon.com/healthlake/",
    docsUrl: "https://docs.aws.amazon.com/healthlake/",
    fields: [
      { key: "region", label: "AWS Region", placeholder: "us-east-1" },
      { key: "endpoint", label: "SageMaker Endpoint", placeholder: "axonnic-emg-inference" },
      { key: "accessKey", label: "Access Key ID", placeholder: "AKIA..." },
      { key: "secretKey", label: "Secret Access Key", placeholder: "****", type: "password" as const },
    ],
  },
  {
    id: "azure-health",
    name: "Azure Health AI",
    description: "Microsoft Azure Health Bot + custom ML model hosting",
    status: "available" as const,
    badge: "HITRUST",
    consoleUrl: "https://portal.azure.com/#view/Microsoft_Azure_Health",
    docsUrl: "https://learn.microsoft.com/en-us/azure/health-bot/",
    fields: [
      { key: "endpoint", label: "Endpoint URL", placeholder: "https://your-resource.cognitiveservices.azure.com/" },
      { key: "apiKey", label: "API Key", placeholder: "****", type: "password" as const },
      { key: "deploymentName", label: "Deployment Name", placeholder: "axonnic-emg-model" },
    ],
  },
  {
    id: "gcp-vertex",
    name: "Google Vertex AI",
    description: "Vertex AI prediction endpoints with healthcare compliance",
    status: "coming_soon" as const,
    badge: "SOC 2",
    consoleUrl: "https://console.cloud.google.com/vertex-ai",
    docsUrl: "https://cloud.google.com/vertex-ai/docs",
    fields: [
      { key: "projectId", label: "Project ID", placeholder: "my-gcp-project" },
      { key: "endpointId", label: "Endpoint ID", placeholder: "1234567890" },
      { key: "serviceAccount", label: "Service Account JSON", placeholder: "Paste JSON key..." },
    ],
  },
];

export function ModelsPage() {
  const [data, setData] = useState<ModelsResponse>({ artifacts: [], active: null });
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState<string | null>(null);
  const [mode, setMode] = useState<InferenceMode>(() => {
    return (localStorage.getItem("axonnic-inference-mode") as InferenceMode) || "local";
  });
  const [expandedProvider, setExpandedProvider] = useState<string | null>(null);
  const [providerConfigs, setProviderConfigs] = useState<Record<string, Record<string, string>>>(() => {
    try {
      return JSON.parse(localStorage.getItem("axonnic-cloud-configs") || "{}");
    } catch { return {}; }
  });
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  const fetchModels = () => {
    fetch(api("/api/models"))
      .then((r) => r.json())
      .then((d: ModelsResponse) => {
        setData({ artifacts: Array.isArray(d.artifacts) ? d.artifacts : [], active: d.active ?? null });
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => { fetchModels(); }, []);

  useEffect(() => {
    localStorage.setItem("axonnic-inference-mode", mode);
  }, [mode]);

  const handleActivate = async (artifact: Artifact) => {
    setActivating(artifact.id);
    try {
      const res = await fetch(api("/api/models/activate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ artifactDir: artifact.dir }),
      });
      if (res.ok) fetchModels();
    } catch { /* ignore */ }
    setActivating(null);
  };

  const activeDir = data.active?.artifact_dir;

  return (
    <div className="flex flex-1 flex-col items-center">
      <div className="w-full max-w-xl flex flex-col gap-6">
        <PageHeader
          title="Models"
          description="Configure inference source and manage classification models"
        />

        {/* Inference mode selector */}
        <div>
          <h2 className="text-sm font-semibold mb-3">Inference Source</h2>
          <div className="flex flex-col gap-3">
            <button
              onClick={() => setMode("cloud")}
              className={`rounded-lg border-2 p-4 text-left transition-all ${
                mode === "cloud"
                  ? "border-primary bg-primary/5"
                  : "border-border/50 bg-card hover:border-border"
              }`}
            >
              <div className="flex items-center gap-3 mb-2">
                <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                  mode === "cloud" ? "bg-primary/15" : "bg-muted"
                }`}>
                  <Cloud className={`h-5 w-5 ${mode === "cloud" ? "text-primary" : "text-muted-foreground"}`} />
                </div>
                <div>
                  <div className="font-medium text-sm">Cloud Provider</div>
                  <div className="text-xs text-muted-foreground">External AI service — HIPAA-compliant hosted inference</div>
                </div>
              </div>
            </button>

            <button
              onClick={() => setMode("local")}
              className={`rounded-lg border-2 p-4 text-left transition-all ${
                mode === "local"
                  ? "border-primary bg-primary/5"
                  : "border-border/50 bg-card hover:border-border"
              }`}
            >
              <div className="flex items-center gap-3 mb-2">
                <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                  mode === "local" ? "bg-primary/15" : "bg-muted"
                }`}>
                  <HardDrive className={`h-5 w-5 ${mode === "local" ? "text-primary" : "text-muted-foreground"}`} />
                </div>
                <div>
                  <div className="font-medium text-sm">Local Model</div>
                  <div className="text-xs text-muted-foreground">On-device ONNX inference — no network required</div>
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Cloud provider section */}
        {mode === "cloud" && (
          <div>
            <h2 className="text-sm font-semibold mb-3">Cloud Providers</h2>
            <div className="flex flex-col gap-3">
              {CLOUD_PROVIDERS.map((provider) => {
                const isExpanded = expandedProvider === provider.id;
                const cfg = providerConfigs[provider.id] || {};

                const updateField = (key: string, value: string) => {
                  setProviderConfigs((prev) => ({
                    ...prev,
                    [provider.id]: { ...(prev[provider.id] || {}), [key]: value },
                  }));
                };

                const handleSave = () => {
                  localStorage.setItem("axonnic-cloud-configs", JSON.stringify(providerConfigs));
                  setSaveStatus(provider.id);
                  setTimeout(() => setSaveStatus(null), 2000);
                };

                return (
                  <div
                    key={provider.id}
                    className={`rounded-lg border bg-card overflow-hidden transition-colors ${
                      isExpanded ? "border-primary/40" : "border-border/50"
                    }`}
                  >
                    <div className="flex items-center justify-between p-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                          <Cloud className="h-5 w-5 text-muted-foreground" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm">{provider.name}</span>
                            <Badge variant="outline" className="text-[10px]">{provider.badge}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">{provider.description}</p>
                        </div>
                      </div>
                      {provider.status === "coming_soon" ? (
                        <span className="text-xs text-muted-foreground shrink-0 ml-3">Coming Soon</span>
                      ) : (
                        <div className="flex flex-col items-end gap-1.5 shrink-0 ml-3">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setExpandedProvider(isExpanded ? null : provider.id)}
                          >
                            Configure
                            {isExpanded ? <ChevronUp className="ml-1 h-3 w-3" /> : <ChevronDown className="ml-1 h-3 w-3" />}
                          </Button>
                          {isExpanded && (
                            <a
                              href={provider.consoleUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-primary hover:underline flex items-center gap-1"
                            >
                              {provider.name}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    {isExpanded && provider.status !== "coming_soon" && (
                      <div className="border-t border-border/30 px-4 py-4 space-y-3 bg-muted/10">
                        {provider.fields.map((field) => (
                          <div key={field.key}>
                            <label className="text-xs font-medium text-muted-foreground mb-1 block">
                              {field.label}
                            </label>
                            <Input
                              type={"type" in field ? field.type : "text"}
                              placeholder={field.placeholder}
                              value={cfg[field.key] || ""}
                              onChange={(e) => updateField(field.key, e.target.value)}
                            />
                          </div>
                        ))}
                        <div className="flex items-center justify-between pt-2">
                          <a
                            href={provider.docsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-muted-foreground hover:text-foreground hover:underline flex items-center gap-1"
                          >
                            Documentation
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <Button size="sm" onClick={handleSave}>
                            {saveStatus === provider.id ? (
                              <><CheckCircle className="h-3 w-3 mr-1" /> Saved</>
                            ) : (
                              <><Save className="h-3 w-3 mr-1" /> Save Configuration</>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground mt-4">
              Cloud inference requires an API key and endpoint configuration. Data is transmitted securely via TLS.
            </p>
          </div>
        )}

        {/* Local model section */}
        {mode === "local" && (
          <>
            {loading ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">Loading...</div>
            ) : (
              <>
                {/* Active model highlight */}
                {activeDir && data.active && (
                  <div>
                    <h2 className="text-sm font-semibold mb-3">Active Model</h2>
                    <div className="rounded-lg border-2 border-emerald-500/30 bg-emerald-500/5 p-6">
                      <div className="flex items-center gap-2 mb-2">
                        <CheckCircle className="h-5 w-5 text-emerald-400" />
                        <span className="text-sm font-medium text-emerald-400">Running</span>
                      </div>
                      {(() => {
                        const activeArtifact = data.artifacts.find((a) => a.dir === activeDir);
                        const meta = activeArtifact?.meta;
                        return (
                          <>
                            <h3 className="text-lg font-semibold">{activeArtifact?.id ?? activeDir}</h3>
                            <div className="flex flex-wrap gap-2 mt-3">
                              {meta?.best_model && <Badge variant="outline">{meta.best_model}</Badge>}
                              {meta?.feature_set && <Badge variant="outline">{meta.feature_set}</Badge>}
                              {meta?.n_features && <Badge variant="outline">{meta.n_features} features</Badge>}
                              {meta?.num_channels && <Badge variant="outline">{meta.num_channels} ch</Badge>}
                              {meta?.window_samples && <Badge variant="outline">{meta.window_samples} window</Badge>}
                            </div>
                            {meta?.classes && meta.classes.length > 0 && (
                              <div className="mt-3">
                                <p className="text-xs text-muted-foreground mb-1">Classification classes:</p>
                                <div className="flex flex-wrap gap-1.5">
                                  {meta.classes.map((c) => (
                                    <Badge key={c} variant="secondary" className="text-xs">{c}</Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                )}

                {/* All local models */}
                <div>
                  <h2 className="text-sm font-semibold mb-3">
                    {data.artifacts.length === 0 ? "No Local Models" : "Available Models"}
                  </h2>
                  {data.artifacts.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border/50 bg-card p-8 text-center">
                      <Brain className="h-10 w-10 mx-auto mb-3 text-muted-foreground/30" />
                      <p className="text-sm text-muted-foreground">No ONNX model artifacts found</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Run <code className="font-mono text-xs">python ml/train.py && python ml/export_onnx.py --artifact-name v1</code> to create one
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {data.artifacts.map((artifact) => {
                        const isActive = artifact.dir === activeDir;
                        const meta = artifact.meta;
                        return (
                          <div
                            key={artifact.id}
                            className={`rounded-lg border p-4 transition-colors ${
                              isActive
                                ? "border-emerald-500/30 bg-emerald-500/5"
                                : artifact.hasOnnx && artifact.hasMeta
                                  ? "border-border/50 bg-card"
                                  : "border-border/30 bg-card opacity-60"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <Brain className="h-4 w-4 text-muted-foreground shrink-0" />
                                  <span className="font-medium text-sm truncate">{artifact.id}</span>
                                  {isActive && (
                                    <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/20 text-xs">Active</Badge>
                                  )}
                                  {(!artifact.hasOnnx || !artifact.hasMeta) && (
                                    <Badge variant="outline" className="text-xs text-amber-500 border-amber-500/30">Incomplete</Badge>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-1.5 mt-1.5 ml-6">
                                  {meta?.best_model && <span className="text-xs text-muted-foreground">{meta.best_model}</span>}
                                  {meta?.feature_set && <span className="text-xs text-muted-foreground">| {meta.feature_set}</span>}
                                  {meta?.n_features && <span className="text-xs text-muted-foreground">| {meta.n_features} feat</span>}
                                  {meta?.num_channels && <span className="text-xs text-muted-foreground">| {meta.num_channels} ch</span>}
                                </div>
                              </div>
                              {!isActive && artifact.hasOnnx && artifact.hasMeta && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleActivate(artifact)}
                                  disabled={activating === artifact.id}
                                  className="shrink-0 ml-3"
                                >
                                  {activating === artifact.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : "Activate"}
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
