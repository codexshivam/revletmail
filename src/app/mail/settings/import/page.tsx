"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, FolderArchive, Loader2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export default function SelfServiceMailImportPage() {
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState<{ imported: number; totalFound: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleUpload = async () => {
    if (!file) return
    setUploading(true)
    setError(null)
    setResult(null)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/mail/import", { method: "POST", body: fd })
      const json = await res.json()
      if (!res.ok || !json.ok) {
        setError(json.error || "Import failed.")
      } else {
        setResult({ imported: json.imported, totalFound: json.totalFound })
      }
    } catch {
      setError("Network error while importing archive.")
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Import Mail Archive</h1>
          <p className="text-xs text-muted-foreground">
            Import `.mbox` (Google Takeout / Thunderbird) or `.eml` messages directly into your RevletMail inbox.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/mail">
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
            Back to Mail
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <FolderArchive className="w-4 h-4" />
            Upload Archive File (up to 25 MB)
          </CardTitle>
          <CardDescription className="text-xs">
            For organization-wide migrations from Google Workspace, Microsoft 365, or IMAP, use{" "}
            <a href="https://app.revlet.me/migrations" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-foreground">
              Revlet Admin Center Migrations
            </a>{" "}
            or read the{" "}
            <a href="https://revlet.me/docs/zero-downtime-migration/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-foreground">
              Zero-Downtime Migration guide
            </a>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex flex-col items-center justify-center p-8 border border-dashed border-border rounded-lg cursor-pointer hover:bg-muted/30 transition-colors">
            <Upload className="w-6 h-6 text-muted-foreground mb-2" />
            <span className="text-xs font-medium">{file ? file.name : "Choose .mbox or .eml file"}</span>
            <input
              type="file"
              accept=".mbox,.eml"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </label>

          {error && <p className="text-xs text-red-500">{error}</p>}
          {result && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Imported {result.imported} of {result.totalFound} message(s) into INBOX.
            </div>
          )}

          <Button onClick={() => void handleUpload()} disabled={!file || uploading}>
            {uploading && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
            Start Import
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
