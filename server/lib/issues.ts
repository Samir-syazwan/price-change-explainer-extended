// Every data problem found while reading the legacy files, with where it is.
export type Severity = 'error' | 'warning' | 'info'

export interface Issue {
  severity: Severity
  file: string
  sheet: string | null
  row: number | null
  message: string
}

export class IssueLog {
  items: Issue[] = []

  add(severity: Severity, file: string, sheet: string | null, row: number | null, message: string): void {
    this.items.push({ severity, file, sheet, row, message })
  }

  count(severity: Severity): number {
    return this.items.filter(i => i.severity === severity).length
  }
}
