$ProjectRoot = "C:\Users\katar\OneDrive\Documents\Desktop\Verdent FS\SpoofGuard\Spoof-Guard-scan-main"

# Ensure dependencies are present before launching services
python -m pip install -r "$ProjectRoot\requirements.txt"

# Launch all services in separate terminal windows
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$ProjectRoot`"; python register_app.py"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$ProjectRoot`"; python verify_app.py"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$ProjectRoot`"; npm run dev -- --host 127.0.0.1 --port 8080"

Write-Host "Started all services in separate terminals."
Write-Host "Frontend: http://127.0.0.1:8080"
Write-Host "Register API docs: http://127.0.0.1:8000/docs"
Write-Host "Verify API docs: http://127.0.0.1:5001/docs"
