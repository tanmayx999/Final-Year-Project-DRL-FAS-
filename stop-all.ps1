$ports = @(8080, 8000, 5001)

foreach ($port in $ports) {
  $listeners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  foreach ($listener in $listeners) {
    Stop-Process -Id $listener.OwningProcess -Force -ErrorAction SilentlyContinue
    Write-Host "Stopped PID $($listener.OwningProcess) on port $port"
  }
}

Write-Host "Stop routine completed."
