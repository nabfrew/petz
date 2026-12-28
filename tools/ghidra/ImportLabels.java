// Apply project labels (labels_rtti.csv, docs/reverse-engineering/labels.csv) to the Ghidra program:
// names functions, and creates those funcs.csv has and the program lacks; a label inside a function
// stays a label.  `A::B::name` -> class namespaces.
// Args: funcs.csv, a file listing the CSV files, one a line (their paths together are too long
// for a Windows command line). Run via tools/ghidra_run.py.
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.*;
import java.io.*;
import java.util.*;

public class ImportLabels extends GhidraScript {
    @Override
    public void run() throws Exception {
        int n = 0;
        String[] args = getScriptArgs();
        Set<Long> starts = new HashSet<>();
        try (BufferedReader r = new BufferedReader(new FileReader(args[0]))) {
            r.readLine();
            for (String line; (line = r.readLine()) != null;) starts.add(Long.decode(line.substring(0, line.indexOf(','))));
        }
        for (String path : java.nio.file.Files.readAllLines(new File(args[1]).toPath())) {
            File f = new File(path);
            if (!f.exists()) { println("missing " + path); continue; }
            BufferedReader r = new BufferedReader(new FileReader(f));
            String line = r.readLine(); // header
            while ((line = r.readLine()) != null) {
                List<String> cols = parseCsv(line);
                if (cols.size() < 2 || cols.get(1).isEmpty() || cols.get(0).contains("!")) continue;
                long va;
                try { va = Long.decode(cols.get(0).trim()); } catch (Exception e) { continue; }
                Address a = toAddr(va);
                if (currentProgram.getMemory().getBlock(a) == null) continue;
                String full = cols.get(1).trim().replace(' ', '_');
                String comment = cols.size() > 2 ? cols.get(2) : "";
                Namespace ns = currentProgram.getGlobalNamespace();
                String name = full;
                int k = full.lastIndexOf("::");
                if (k > 0 && !full.contains("operator")) {
                    name = full.substring(k + 2);
                    ns = getNs(full.substring(0, k));
                }
                if (name.isEmpty()) continue;
                boolean exec = currentProgram.getMemory().getBlock(a).isExecute();
                Function fn = getFunctionAt(a);
                if (fn == null && exec && starts.contains(va)) {
                    disassemble(a);
                    fn = createFunction(a, null);
                }
                // labels_rtti.csv's Class::vfNN is for functions without a name
                if (fn != null && name.matches("vf[0-9A-F]+") && fn.getSymbol().getSource() != SourceType.DEFAULT) continue;
                try {
                    if (fn != null) { fn.setParentNamespace(ns); fn.setName(name, SourceType.USER_DEFINED); }
                    else currentProgram.getSymbolTable().createLabel(a, name, ns, SourceType.USER_DEFINED).setPrimary();
                    if (!comment.isEmpty()) setPlateComment(a, comment);
                    n++;
                } catch (Exception e) { println("skip " + full + ": " + e.getMessage()); }
            }
            r.close();
        }
        println("ImportLabels: applied " + n);
    }

    Namespace getNs(String path) throws Exception {
        Namespace ns = currentProgram.getGlobalNamespace();
        SymbolTable st = currentProgram.getSymbolTable();
        for (String part : path.split("::")) {
            Namespace c = st.getNamespace(part, ns);
            if (c == null) c = st.createClass(ns, part, SourceType.USER_DEFINED);
            ns = c;
        }
        return ns;
    }

    static List<String> parseCsv(String s) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean q = false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (q) { if (c == '"') { if (i + 1 < s.length() && s.charAt(i + 1) == '"') { cur.append('"'); i++; } else q = false; } else cur.append(c); }
            else if (c == '"') q = true;
            else if (c == ',') { out.add(cur.toString()); cur.setLength(0); }
            else cur.append(c);
        }
        out.add(cur.toString());
        return out;
    }
}
