export function exportDirectoryError(path: string) {
  return path.trim() ? null : "Choose an export folder";
}
