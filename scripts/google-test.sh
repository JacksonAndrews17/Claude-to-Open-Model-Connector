#!/usr/bin/env bash
# Runs scripts/cloud-test.sh on a Google Cloud machine with one 96 GB graphics card, from Cloud Shell in the browser.
#   bash google-test.sh check     looks at what is allowed. Makes nothing and costs nothing
#   bash google-test.sh start     asks first, makes the machine, shows the test, and deletes the machine at the end
#   bash google-test.sh results   after the tab was closed: fetches the results, and deletes the machine if the test is over
#   bash google-test.sh gone      shows that nothing is left
#
# Google itself deletes the machine and its disk after LIMIT_MINUTES, even if this script or the test breaks. The one gap: a
# machine that stops by itself loses that limit, and its disk stays. So always run "gone" at the end. The machine has
# no key and no account of its own, so it can change nothing in the project, and so it can't delete itself sooner. This script does that.
set -u
LIMIT_MINUTES=150
HOURLY=4.50          # US dollars, listed by Google in October 2026 for g4-standard-48.
REGION=${REGION:-us-central1}
NAME=halfdoor-test TYPE=g4-standard-48 DISK_GB=200
IMAGE=common-cu129-ubuntu-2204-nvidia-580 IMAGE_PROJECT=deeplearning-platform-release
SCRIPT=https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/scripts/cloud-test.sh
RESULTS=$HOME/halfdoor-results.txt
most=$(awk "BEGIN{printf \"%.0f\", $HOURLY * $LIMIT_MINUTES / 60 + 0.5}")

PROJECT=$(gcloud config get-value project 2>/dev/null)
[ -n "$PROJECT" ] && [ "$PROJECT" != "(unset)" ] || { echo "No project is chosen. Pick one at the top of the Google Cloud page, then open Cloud Shell again."; exit 1; }

# Prints the zone, or nothing. Fails if Google could not be asked, so that no answer is never taken for "gone".
where() { gcloud compute instances list --filter="name=$NAME" --format='value(zone.basename())'; }
# What the machine wrote to its screen. Our lines start with HD|, because Google mixes in its own.
screen() { gcloud compute instances get-serial-port-output "$NAME" --zone="$1" --port=1 2>/dev/null | tr -d '\r' | sed -n 's/^.*HD| \{0,1\}//p'; }
saved() { gcloud logging read "resource.type=\"gce_instance\" AND logName=\"projects/$PROJECT/logs/serialconsole.googleapis.com%2Fserial_port_1_output\" AND textPayload:\"HD|\"" --freshness=7d --order=asc --limit=20000 --format='value(textPayload)' | tr -d '\r' | sed -n 's/^.*HD| \{0,1\}//p'; }
remove() {
  echo "Deleting the machine and its disk."
  gcloud compute instances delete "$NAME" --zone="$1" --delete-disks=all --quiet || echo "That did not work. Google deletes it when its time is up. Run this to check:  bash google-test.sh gone"
}
gone() {
  local machines disks
  machines=$(gcloud compute instances list --format='table(name,zone.basename(),status)') && disks=$(gcloud compute disks list --format='table(name,zone.basename(),sizeGb)') || { echo "Google could not be asked. Look at the page VM instances instead."; return 1; }
  if [ -z "$machines$disks" ]; then echo "Nothing is left: no machines and no disks in $PROJECT."; else echo "Still in $PROJECT:"; echo "$machines"; echo "$disks"; fi
}
# Shows what is new until the test ends, and then deletes the machine.
follow() {
  local zone=$1 shown=0 all n
  while :; do
    all=$(screen "$zone"); n=$(printf '%s' "$all" | grep -c '')
    [ -n "$all" ] && printf '%s\n' "$all" >"$RESULTS"
    if [ "$n" -gt "$shown" ]; then printf '%s\n' "$all" | tail -n +$((shown + 1)); shown=$n; fi
    if printf '%s\n' "$all" | grep -q '^THE TEST IS OVER'; then echo; echo "The results are in $RESULTS"; remove "$zone"; gone; return; fi
    if at=$(where) && [ -z "$at" ]; then echo "The machine is gone. Its time was up. Run this for what it wrote:  bash google-test.sh results"; return; fi
    # A machine that stopped by itself also lost its time limit, and its disk would stay.
    case "$(gcloud compute instances describe "$NAME" --zone="$zone" --format='value(status)' 2>/dev/null)" in
      TERMINATED | STOPPING | STOPPED | SUSPENDED) echo "The machine stopped before the end."; remove "$zone"; gone; return ;;
    esac
    sleep "${WAIT:-30}"
  done
}

case "${1:-}" in
  check)
    echo "Project: $PROJECT"
    gcloud services list --enabled --filter=config.name=compute.googleapis.com --format='value(config.name)' | grep -q . || { echo "Compute Engine is off. Open the page Compute Engine once and press Enable, then run this again."; exit 1; }
    zones=$(gcloud compute machine-types list --filter="name=$TYPE" --format='value(zone)' | sort)
    echo "Places with this machine in $REGION: $(echo "$zones" | grep "^$REGION-" | tr '\n' ' ')"
    echo "$zones" | grep -q "^$REGION-" || echo "  None. Pick another region from these:  $(echo "$zones" | sed 's/-[^-]*$//' | sort -u | tr '\n' ' ')"
    gcloud compute images describe-from-family "$IMAGE" --project="$IMAGE_PROJECT" --format='value(name)' >/dev/null || echo "Google no longer has the system $IMAGE. Tell Claude before you start."
    cards=$(gcloud compute project-info describe --flatten=quotas --filter='quotas.metric=GPUS_ALL_REGIONS' --format='value(quotas.limit)')
    echo "Graphics cards allowed in all regions together: ${cards:-not known}. It has to be 1 or more."
    echo "Google also has a limit for this card in each region. This can't see that one. Look at the Quotas page for RTX PRO 6000 in $REGION."
    gone ;;
  start)
    at=$(where) || exit 1
    [ -z "$at" ] || { echo "The machine is there already. To see the test, run:  bash google-test.sh results"; exit 1; }
    echo "This makes one machine in the project $PROJECT. It costs about \$$HOURLY an hour and is deleted after $LIMIT_MINUTES minutes at the latest, so about \$$most at most."
    echo "Google takes it from your free credit first. If the credit is used up or has run out, it charges your card."
    read -r -p "Type yes to start: " answer; [ "$answer" = yes ] || { echo "Nothing was made."; exit; }
    work=$(mktemp -d); curl -fsSL -o "$work/test.sh" "$SCRIPT" && bash -n "$work/test.sh" || { echo "The test could not be fetched. Nothing was made."; exit 1; }
    # Runs at boot, as root. Everything it says goes to the machine's screen, where it can be read without a key.
    { printf '#!/bin/bash\ncat >/root/cloud-test.sh <<"HALFDOOR_END"\n'; cat "$work/test.sh"; printf '\nHALFDOOR_END\n'; cat <<'BOOT'
exec 3>/dev/ttyS0
{
  for _ in $(seq 60); do nvidia-smi >/dev/null 2>&1 && break; sleep 5; done
  nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader || echo "The graphics card did not answer."
BOOT
      echo "  TRY='${TRY:-}' bash /root/cloud-test.sh --google"; cat <<'BOOT'
  echo "THE TEST IS OVER"
} 2>&1 | while IFS= read -r line; do printf 'HD| %s\r\n' "$line" >&3; done
BOOT
    } >"$work/boot.sh"
    bash -n "$work/boot.sh" || { echo "The start script is broken. Nothing was made."; exit 1; }
    zone=
    for z in $(gcloud compute machine-types list --filter="name=$TYPE" --format='value(zone)' | grep "^$REGION-" | sort); do
      echo "Trying $z"
      if gcloud compute instances create "$NAME" --zone="$z" --machine-type="$TYPE" --maintenance-policy=TERMINATE --no-restart-on-failure \
        --max-run-duration="${LIMIT_MINUTES}m" --instance-termination-action=DELETE \
        --image-family="$IMAGE" --image-project="$IMAGE_PROJECT" --boot-disk-type=hyperdisk-balanced --boot-disk-size="${DISK_GB}GB" --boot-disk-auto-delete \
        --no-service-account --no-scopes --metadata=serial-port-logging-enable=true,block-project-ssh-keys=true --metadata-from-file=startup-script="$work/boot.sh" 2>"$work/error"; then zone=$z; break; fi
      cat "$work/error"
      at=$(where) || exit 1; [ -z "$at" ] || { zone=$at; break; }   # An error, but it was made after all.
      if grep -qi quota "$work/error"; then echo "Google does not allow this card yet. Ask for the quota first (step 3 in docs/larger-models.md). Nothing was made."; gone; exit 1; fi
    done
    [ -n "$zone" ] || { echo "No machine could be made. If it says there is no capacity, try again later, or another region:  REGION=us-east4 bash google-test.sh start"; gone; exit 1; }
    # Never leave a machine running that Google would not delete by itself.
    rule=$(gcloud compute instances describe "$NAME" --zone="$zone" --format='value(scheduling.instanceTerminationAction,scheduling.maxRunDuration.seconds,disks[0].autoDelete)' | tr A-Z a-z)
    [ "$rule" = "$(printf 'delete\t%s\ttrue' $((LIMIT_MINUTES * 60)))" ] || { echo "Google did not confirm that it will delete the machine by itself ($rule)."; remove "$zone"; gone; exit 1; }
    echo "Started. Google deletes it after $LIMIT_MINUTES minutes, even if this tab closes. Keep it open if you can: the machine is then deleted as soon as the test ends."
    echo "If the tab closes, open Cloud Shell again and run:  bash google-test.sh results"
    follow "$zone" ;;
  results)
    zone=$(where) || exit 1
    if [ -n "$zone" ]; then follow "$zone"; exit; fi
    text=$(saved)
    [ -n "$text" ] || { echo "No results were found in Google's log. ${RESULTS} may have what was seen earlier."; exit 1; }
    printf '%s\n' "$text" | tee "$RESULTS"; echo; echo "The results are in $RESULTS"; gone ;;
  gone) gone ;;
  *) sed -n '2,6p' "$0"; exit 1 ;;
esac
