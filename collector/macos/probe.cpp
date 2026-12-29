// Only emit Codex candidates and same-user ancestors. Never request argv or paths.
#include <libproc.h>
#include <unistd.h>
#include <cstring>
#include <iostream>
#include <map>
#include <set>
#include <vector>

using namespace std;
using Identity = pair<int, uint64_t>;
static uint64_t checked_start(int pid) {
    proc_bsdinfo b{};
    if(proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &b, sizeof b) != sizeof b ||
       b.pbi_pid != unsigned(pid) || b.pbi_uid != getuid() || !b.pbi_start_tvsec) return 0;
    return b.pbi_start_tvsec*1000000 + b.pbi_start_tvusec;
}
struct Row { int parent; uint64_t start; bool target; };

int main() {
    map<Identity, int> missing;
    for (;;) {
        int size = proc_listpids(PROC_UID_ONLY, getuid(), nullptr, 0);
        if (size <= 0 || size > 4*1024*1024) return 1;
        vector<int> ids(size / sizeof(int) + 256);
        int bytes = int(ids.size() * sizeof(int));
        int used = proc_listpids(PROC_UID_ONLY, getuid(), ids.data(), bytes);
        if (used <= 0 || used >= bytes || used % sizeof(int)) return 1;
        ids.resize(used / sizeof(int));
        set<int> present(ids.begin(), ids.end()), selected;
        if (!present.count(getpid())) return 1;
        map<int, Row> rows;
        bool partial = false;
        for (int pid : present) {
            if (pid <= 0) continue;
            proc_bsdinfo b{};
            if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &b, sizeof b) != sizeof b ||
                b.pbi_pid != unsigned(pid) || b.pbi_uid != getuid() || !b.pbi_start_tvsec) {
                partial = true;
                continue;
            }
            rows[pid] = {int(b.pbi_ppid), b.pbi_start_tvsec*1000000 + b.pbi_start_tvusec,
                         strncmp(b.pbi_name, "codex", sizeof b.pbi_name) == 0};
        }
        for (auto &[pid, row] : rows) {
            if (!row.target) continue;
            missing[{pid, row.start}] = 0;
            int p = pid;
            while (rows.count(p) && selected.insert(p).second) p = rows.at(p).parent;
        }
        // Recheck selected identities immediately before forming ancestry. If a
        // PID was reused or its query failed, don't emit an obsolete row/edge.
        for(auto it=selected.begin();it!=selected.end();) {
            int pid=*it;
            if(checked_start(pid)!=rows.at(pid).start) {
                partial=true;
                it=selected.erase(it);
            } else ++it;
        }
        if(selected.size()>10000||missing.size()>10000)return 1;
        cout << "{\"partial\":" << boolalpha << partial << ",\"rows\":[";
        const char *sep = "";
        for (int pid : selected) {
            auto r = rows.at(pid);
            cout << sep << '[' << pid << ',' << r.start << ',' << r.target;
            if (selected.count(r.parent) && rows.at(r.parent).start <= r.start)
                cout << ',' << r.parent << ',' << rows.at(r.parent).start;
            cout << ']';
            sep = ",";
        }
        cout << "],\"exits\":[";
        sep = "";
        for (auto it = missing.begin(); it != missing.end();) {
            auto [pid, start] = it->first;
            // A denied lookup is not evidence of absence.
            if (present.count(pid) && (!rows.count(pid) || rows.at(pid).start == start))
                it->second = 0;
            else if (++it->second == 2) {
                cout << sep << '[' << pid << ',' << start << ']';
                sep = ",";
                it = missing.erase(it);
                continue;
            }
            ++it;
        }
        cout << "]}" << endl;
        sleep(1);
    }
}
