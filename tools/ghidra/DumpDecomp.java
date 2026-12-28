// Decompile functions to OUTDIR/<VA>.c (one file per function) + OUTDIR/index.tsv.
// Args: OUTDIR THREADS [VA ...]   (no VAs = every function)
import ghidra.app.decompiler.*;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.listing.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class DumpDecomp extends GhidraScript {
    @Override
    public void run() throws Exception {
        String[] args = getScriptArgs();
        File out = new File(args[0]);
        out.mkdirs();
        int threads = Integer.parseInt(args[1]);
        List<Function> fns = new ArrayList<>();
        if (args.length > 2) {
            for (int i = 2; i < args.length; i++) {
                Function f = getFunctionContaining(toAddr(Long.decode(args[i])));
                if (f == null) {                    // a DLL (tools/dlldecomp.py): code only a vtable points to
                    disassemble(toAddr(Long.decode(args[i])));
                    f = createFunction(toAddr(Long.decode(args[i])), null);
                }
                if (f != null) fns.add(f); else println("no function at " + args[i]);
            }
        } else {
            for (Function f : currentProgram.getFunctionManager().getFunctions(true)) fns.add(f);
        }
        AtomicInteger next = new AtomicInteger(), n = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<Future<?>> jobs = new ArrayList<>();
        for (int t = 0; t < threads; t++) {
            jobs.add(pool.submit(() -> {            // each thread has its own decompiler process
                DecompInterface d = new DecompInterface();
                d.setOptions(new DecompileOptions());
                d.toggleCCode(true);
                d.toggleSyntaxTree(false);
                d.openProgram(currentProgram);
                for (int k; (k = next.getAndIncrement()) < fns.size() && !monitor.isCancelled();) {
                    Function f = fns.get(k);
                    String va = String.format("%08X", f.getEntryPoint().getOffset());
                    DecompileResults r = d.decompileFunction(f, 120, monitor);
                    String c = (r != null && r.decompileCompleted()) ? r.getDecompiledFunction().getC() : "/* decompile failed: " + (r == null ? "null" : r.getErrorMessage()) + " */\n";
                    try (PrintWriter w = new PrintWriter(new FileWriter(new File(out, va + ".c")))) {
                        w.println("// " + f.getName(true) + " @ " + va + "  (" + f.getBody().getNumAddresses() + " bytes)");
                        w.print(c);
                    }
                    if (n.incrementAndGet() % 1000 == 0) println("decompiled " + n + "/" + fns.size());
                }
                d.dispose();
                return null;
            }));
        }
        pool.shutdown();
        for (Future<?> j : jobs) j.get();           // rethrows a thread's exception
        try (PrintWriter idx = new PrintWriter(new FileWriter(new File(out, args.length > 2 ? "index_partial.tsv" : "index.tsv")))) {
            for (Function f : fns)
                idx.println(String.format("%08X", f.getEntryPoint().getOffset()) + "\t" + f.getName(true) + "\t" + f.getBody().getNumAddresses());
        }
        println("DumpDecomp: wrote " + n + " functions to " + out);
    }
}
