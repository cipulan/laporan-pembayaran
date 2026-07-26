#!/bin/bash
cd /home/ubuntu/bot-wa
node --import ./node_modules/tsx/dist/loader.mjs server.ts > /tmp/bot-wa.log 2>&1 &
echo $!
