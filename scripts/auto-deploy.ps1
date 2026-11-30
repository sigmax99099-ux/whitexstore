param(
  [string]$Message = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

Write-Host ""
Write-Host "=== White X Store - Safe Auto-Deploy ===" -ForegroundColor Cyan

# 1. Verify syntax and ensure no destructive DB calls
Write-Host "[1/4] Running syntax and database safety checks..." -ForegroundColor Yellow
node scripts/verify-build.js
if ($LASTEXITCODE -ne 0) {
  Write-Error "Build verification failed. Aborting deploy."
  exit 1
}

# 2. Ensure secrets (.env) are never tracked or staged
$envTracked = git ls-files .env .env.local
if ($envTracked) {
  Write-Error ".env is tracked by git! Remove it from index with 'git rm --cached .env' before deploying."
  exit 1
}

# 3. Stage and commit clean changes if working tree is dirty
Write-Host "[2/4] Checking git working tree..." -ForegroundColor Yellow
$dirty = git status --porcelain -- api lib public server services scripts sql package.json vercel.json .github .gitignore .env.example DEPLOYMENT.md
if ($dirty) {
  git add api/ lib/ public/ server/ services/ sql/ scripts/verify-build.js scripts/auto-deploy.ps1 package.json vercel.json .github/ .gitignore .env.example DEPLOYMENT.md
  if (-not $Message) {
    $stamp = Get-Date -Format "yyyy-MM-dd HH:mm"
    $Message = "chore: auto-deploy update ($stamp)"
  }
  Write-Host "[3/4] Committing changes: $Message" -ForegroundColor Yellow
  git commit -m $Message
} else {
  Write-Host "[3/4] Working tree clean; checking unpushed commits..." -ForegroundColor Green
}

# 4. Push to origin/main (triggers GitHub Actions verify + Vercel Production auto-deploy)
Write-Host "[4/4] Pushing to origin/main (Neon DB client data remains untouched)..." -ForegroundColor Yellow
git push origin main
if ($LASTEXITCODE -ne 0) {
  Write-Error "git push failed. Ensure GitHub authentication is signed in, then run 'npm run deploy' again."
  exit 1
}

Write-Host ""
Write-Host "Push complete! GitHub Actions and Vercel will now deploy automatically without affecting Neon PostgreSQL client data." -ForegroundColor Green
