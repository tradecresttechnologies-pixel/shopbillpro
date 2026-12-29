# Support v2 deploy
No SQL (110 already run).
PowerShell:
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-support-v2-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/support-chat.test.js; git add -A; git commit -m "Support Help Centre in Settings v2"; git push
Then test: Settings > Help & Support > Support Chat, send ticket, admin Support Inbox reply.
