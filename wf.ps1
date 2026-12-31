$entry = Join-Path $PSScriptRoot 'wf/wf.mjs'
& node $entry @args
exit $LASTEXITCODE
