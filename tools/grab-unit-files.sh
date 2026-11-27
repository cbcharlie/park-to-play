#!/bin/sh
# grab-unit-files.sh - collect what this project needs from an iDrive 7 unit.
#
# Run it ON the head unit (root), then pull the tarball it prints. It reads
# only, writes under /tmp, and never modifies anything it copies.
#
#   sh grab-unit-files.sh                 # /tmp/parktoplay-unit.tgz
#   OUT=/data/ptp sh grab-unit-files.sh   # somewhere that survives a reboot
#   PTP_NO_LOGS=1 sh grab-unit-files.sh   # skip journalctl (slow units)
#   PTP_ROOT=/tmp/fake-unit sh grab-unit-files.sh   # what the tests use
#
# What it is after, and why:
#
#   sdk/      one BMW app's javascript/app.js (x_call is on every unit). BMW
#             does not ship oap-sdk as a module: it is browserified into every
#             app. This is the file kit/tools/extract_sdk.js rebuilds oap-sdk
#             from, which is what makes `require('oap-sdk/...')` real here.
#   store/    MGU Store's own folder: its mgu-render daemon, its renderer
#             client and its protocol notes. It is the renderer we talk to.
#   stock/    a full-screen stock app's ID7 page, to compare ours against.
#   runtime/  this app's installed tree once it is installed (how the linker
#             named the modules) and its log.
#   info/     node version, sockets, mounts, SOME/IP interfaces, app list.
#
# Before you share the tarball: logs can contain the VIN and telematics ids,
# and the SDK plus the Store's source are not ours to publish. Read info/ and
# strip what you do not want to hand over; keep sdk/ and store/ out of git.

set -u

ROOT=${PTP_ROOT:-}
OUT=${OUT:-/tmp/parktoplay-unit}
TGZ=${TGZ:-/tmp/parktoplay-unit.tgz}
APP_ID=parktoplay_console
STORE_HINTS="mgu mgu-store mgu_store mgu-render mgu_render"

say() { printf '%s\n' "$*"; }
warn() { printf 'WARN  %s\n' "$*"; }
got() { printf 'OK    %s\n' "$*"; }
miss() { printf 'MISS  %s\n' "$*"; }

# Everything is read through $ROOT so this can be exercised on a desktop.
p() { printf '%s%s' "$ROOT" "$1"; }
exists() { [ -e "$(p "$1")" ]; }

mkdir -p "$OUT/info" "$OUT/sdk" "$OUT/store" "$OUT/stock" "$OUT/runtime" || exit 1

copy_file() { # copy_file <path-on-unit> <dir-in-out> [name]
    if [ -f "$(p "$1")" ]; then
        mkdir -p "$OUT/$2"
        cp -f "$(p "$1")" "$OUT/$2/${3:-$(basename "$1")}" 2>/dev/null &&
            got "$1" || warn "could not copy $1"
        return 0
    fi
    return 1
}

copy_tree() { # copy_tree <dir-on-unit> <dir-in-out> <tar-excludes...>
    src="$1"; dst="$2"; shift 2
    if [ ! -d "$(p "$src")" ]; then
        return 1
    fi
    mkdir -p "$OUT/$dst"
    set -- "$@" --exclude=node_modules --exclude=media --exclude='*.png' \
        --exclude='*.jpg' --exclude='*.mp4' --exclude='*.wav' --exclude='*.ogg'
    if tar -cf - -C "$(p "$src")" "$@" . 2>/dev/null | tar -xf - -C "$OUT/$dst" 2>/dev/null; then
        got "$src/ -> $dst/"
        return 0
    fi
    warn "could not archive $src"
    return 1
}

############################ info ############################

{
    echo "collected: $(date 2>/dev/null)"
    echo
    echo "== uname =="; uname -a 2>&1
    echo; echo "== os-release =="; cat /etc/os-release 2>&1
    echo; echo "== node =="; command -v node 2>&1; node -v 2>&1; node -p 'process.versions' 2>&1
    echo; echo "== whoami =="; id 2>&1
    echo; echo "== app folders =="
    ls -la /var/opt 2>&1
    ls -la /var/opt/public/oap 2>&1
    ls -la /usr/lib/oap-mainapp/preinstalled_apps 2>&1
} >"$OUT/info/unit.txt" 2>&1
got "info/unit.txt"

{
    echo "== renderer sockets =="
    ls -la /run/mgu-render /run/mgu-renderd /run 2>&1 | grep -i -e mgu -e render -e '^/run' -e total
    echo; echo "== processes =="
    ps w 2>/dev/null | grep -i -e mgu -e render -e oap | grep -v grep
} >"$OUT/info/renderer.txt" 2>&1
got "info/renderer.txt"

{
    echo "== usb =="
    mount 2>/dev/null | grep -i -e usb -e media
    ls -la /media /media/usb0 /media/usb1 /mnt 2>&1
} >"$OUT/info/usb.txt" 2>&1
got "info/usb.txt"

if [ -f "$(p /etc/oap/someip/someip-interfaces.json)" ]; then
    copy_file /etc/oap/someip/someip-interfaces.json info someip-interfaces.json
    grep -o -e 'RemoteHmi[A-Za-z]*' -e 'EntryPoint[A-Za-z]*' \
        -e 'ResourceManager' -e 'ResourceBundle' -e 'StringBundle' -e 'Certification' \
        "$(p /etc/oap/someip/someip-interfaces.json)" 2>/dev/null | sort -u \
        >"$OUT/info/someip-interfaces-we-use.txt"
else
    miss "/etc/oap/someip/someip-interfaces.json"
fi

############################ sdk ############################

SDK_APP_JS=""
SDK_FOUND=0
for candidate in \
    /var/opt/public/oap/oap_12204/source/javascript/app.js \
    /var/opt/public/oap/*/source/javascript/app.js; do
    if exists "$candidate"; then
        SDK_APP_JS="$candidate"
        break
    fi
done

if [ -n "$SDK_APP_JS" ]; then
    size=$(wc -c <"$(p "$SDK_APP_JS")" 2>/dev/null | tr -d ' ')
    [ "${size:-0}" -gt 20000000 ] && warn "$SDK_APP_JS is $size bytes; copying anyway"
    if copy_file "$SDK_APP_JS" sdk app.js; then
        SDK_FOUND=1
        say "      this is the file for: node kit/tools/extract_sdk.js sdk/app.js"
    fi
    # The donor's own tree, to compare shapes with ours.
    donor_dir=$(dirname "$(dirname "$SDK_APP_JS")")
    for f in package.json manifest.json permissions.json deploy.json; do
        copy_file "$donor_dir/$f" sdk "$f" || true
    done
    copy_tree "$donor_dir/rhmiData" sdk/rhmiData || true
else
    # No installed app tree: the shipped .tgz carries javascript/app.js.
    for tgz in $(p /usr/lib/oap-mainapp/preinstalled_apps)/*.tgz; do
        [ -f "$tgz" ] || continue
        tar -tzf "$tgz" 2>/dev/null | grep -q 'javascript/app\.js$' || continue
        name=$(basename "$tgz" .tgz)
        mkdir -p "$OUT/sdk/$name"
        if tar -xzf "$tgz" -C "$OUT/sdk/$name" 2>/dev/null; then
            bundle=$(find "$OUT/sdk/$name" -path '*javascript/app.js' 2>/dev/null | head -n 1)
            got "$tgz (javascript/app.js inside)"
            [ -n "$bundle" ] && say "      this is the file for: node kit/tools/extract_sdk.js ${bundle#"$OUT/"}"
            SDK_FOUND=1
            break
        fi
    done
fi

[ "$SDK_FOUND" = "1" ] || miss "a BMW app bundle (javascript/app.js) - the oap-sdk donor"

############################ store ############################

STORE_DIR=""
for dir in $(p /var/opt)/*/; do
    [ -d "$dir" ] || continue
    name=$(basename "$dir")
    for hint in $STORE_HINTS; do
        case "$name" in
            *"$hint"*) STORE_DIR="/var/opt/$name"; break ;;
        esac
    done
    [ -n "$STORE_DIR" ] && break
done

if [ -z "$STORE_DIR" ]; then
    # No folder named after the Store: any app with a native renderer counts.
    for dir in $(p /var/opt)/*/native; do
        [ -d "$dir" ] || continue
        if ls "$dir" 2>/dev/null | grep -q -i -e render -e mgu; then
            STORE_DIR=$(dirname "$dir")
            STORE_DIR="/var/opt/$(basename "$STORE_DIR")"
            break
        fi
    done
fi

if [ -n "$STORE_DIR" ]; then
    copy_tree "$STORE_DIR" store || true
    if [ -e "$(p "$STORE_DIR")/native" ]; then
        du -sk "$OUT/store" 2>/dev/null | awk '{print "      store/ is " $1 " KB"}'
    fi
    say "      looking for the daemon and its client:"
    find "$OUT/store" -maxdepth 3 \( -name '*render*' -o -name '*.md' -o -name '*.h' -o -name '*.c' \) 2>/dev/null |
        sed 's|^|        |' | head -40
else
    miss "MGU Store's own folder under /var/opt (mgu-render lives there)"
fi

############################ stock page ############################

for dir in $(p /var/opt)/*/ $(p /usr/lib/oap-mainapp/preinstalled_apps)/*/; do
    [ -d "$dir" ] || continue
    name=$(basename "$dir")
    rel=${dir#"$ROOT"}
    case "$name" in
        *doom*|*Doom*|*DOOM*|*video*|*Video*|*arcade*|*game*)
            copy_tree "${rel%/}/rhmiData" "stock/$name" --exclude='*.js' || true
            ;;
    esac
done
[ -d "$OUT/stock" ] && [ -n "$(ls -A "$OUT/stock" 2>/dev/null)" ] ||
    miss "a full-screen stock app (Doom/video) to compare the ID7 page with"

############################ our app ############################

APP_DIR="/var/opt/$APP_ID"
if [ -d "$(p "$APP_DIR")" ]; then
    ls -laR "$(p "$APP_DIR")" >"$OUT/runtime/installed-tree.txt" 2>&1
    got "$APP_DIR (listing)"
    copy_file "$APP_DIR/package.json" runtime package.json || true
    for version_dir in $(p "$APP_DIR")/versions/*/; do
        [ -d "$version_dir" ] || continue
        v=$(basename "$version_dir")
        copy_file "$APP_DIR/versions/$v/package.json" "runtime/$v" package.json || true
        copy_file "$APP_DIR/versions/$v/manifest.json" "runtime/$v" manifest.json || true
        copy_tree "$APP_DIR/versions/$v/javascript" "runtime/$v/javascript" || true
        # The installed app.js is the linker's output: it shows how it named
        # and joined the modules. Big, but worth it.
        if [ -f "$(p "$APP_DIR")/versions/$v/javascript/app.js" ]; then
            sz=$(wc -c <"$(p "$APP_DIR")/versions/$v/javascript/app.js" | tr -d ' ')
            if [ "${sz:-0}" -le 12000000 ]; then
                copy_file "$APP_DIR/versions/$v/javascript/app.js" "runtime/$v" app.js || true
            else
                warn "installed app.js is $sz bytes; left out"
            fi
        fi
    done
else
    miss "$APP_DIR - install Park To Play on the unit first, then re-run"
fi

if [ "${PTP_NO_LOGS:-0}" != "1" ] && command -v journalctl >/dev/null 2>&1; then
    journalctl -b -n 40000 2>/dev/null |
        grep -i -e parktoplay -e 'mgu-render' -e 'mgu_render' -e 'oap-sdk' -e 'oap_mainapp' \
            >"$OUT/runtime/journal.txt"
    got "runtime/journal.txt ($(wc -l <"$OUT/runtime/journal.txt" 2>/dev/null | tr -d ' ') lines)"
else
    warn "journalctl skipped or unavailable; add logs by hand if you can"
fi

############################ pack ############################

note="$OUT/README.txt"
cat >"$note" <<'EOF'
Park To Play - what was collected from this unit
================================================

info/     node and OS version, app folders, renderer sockets and processes,
          mounts and USB paths, SOME/IP interfaces, the app list.
sdk/      one BMW app's javascript/app.js and its tree. Feed app.js to
          idrive7-apps' kit/tools/extract_sdk.js to rebuild oap-sdk, then the
          emulator can build this app for real. Not redistributable: keep it
          out of git and out of anything you publish.
store/    MGU Store's folder: the mgu-render daemon, the renderer client and
          its notes. GPL-3.0, also not ours to publish.
stock/    a stock full-screen app's ID7 page, to compare ours against.
runtime/  how this app was installed (module names the linker used) and its
          log, if it is installed.

Before sharing: info/, runtime/ and the logs can contain the VIN, telematics
ids and other vehicle identifiers. Read them, strip what you do not want to
hand over, and do not commit sdk/, store/ or stock/ to the repository.

Nothing here is modified by the script; it only reads and copies.
EOF

if tar -czf "$TGZ" -C "$(dirname "$OUT")" "$(basename "$OUT")" 2>/dev/null; then
    size=$(du -h "$TGZ" 2>/dev/null | awk '{print $1}')
    say ""
    say "collected into $OUT"
    say "tarball: $TGZ${size:+ ($size)}"
    say ""
    say "Pull it off the unit now (scp/ssh) - /tmp is cleared on reboot:"
    say "  scp root@<unit>:$TGZ ."
    say ""
    say "Then here: node kit/tools/extract_sdk.js <tarball>/sdk/app.js   (idrive7-apps)"
else
    warn "could not write $TGZ"
fi

if [ "$SDK_FOUND" != "1" ]; then
    say ""
    warn "No SDK donor bundle was found: without it the emulator still needs our fake SDK,"
    warn "and nothing on the unit's OnlineApp lifecycle can be checked."
fi
