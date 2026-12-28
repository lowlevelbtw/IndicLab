// Independent ICU4J published-row diagnostic. No IndicLab runtime changes.
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import com.ibm.icu.lang.UCharacter;
import com.ibm.icu.text.BreakIterator;
import com.ibm.icu.text.Normalizer2;
import com.ibm.icu.util.ULocale;
import com.ibm.icu.util.VersionInfo;

class Unicode18Icu4j {
    static void require(boolean v, String reason) {
        if (!v) throw new IllegalStateException(reason);
    }
    static List<String> read(Path path, String digest, int size, String header) throws Exception {
        byte[] bytes = Files.readAllBytes(path);
        require(bytes.length == size, "Incorrect byte length: " + path);
        require(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)).equals(digest), "SHA-256 mismatch: " + path);
        List<String> lines = Files.readAllLines(path, StandardCharsets.UTF_8);
        require(lines.get(0).equals(header), "Incorrect data header: " + path);
        return lines;
    }
    static int scalar(String s) {
        require(s.matches("[0-9A-Fa-f]{4,6}"), "Invalid scalar token: " + s);
        int cp = Integer.parseInt(s, 16);
        require(Character.isValidCodePoint(cp) && (cp < 0xD800 || cp > 0xDFFF), "Non-scalar: " + s);
        return cp;
    }
    static String decode(String field) {
        StringBuilder out = new StringBuilder();
        String t = field.strip();
        require(!t.isEmpty(), "Empty normalization column");
        for (String token : t.split("\\s+")) out.appendCodePoint(scalar(token));
        return out.toString();
    }
    static String payload(String line) { return line.split("#", 2)[0].strip(); }
    static String hex(String s) {
        return String.join(" ", s.codePoints().mapToObj(x -> String.format(Locale.ROOT,"%04X",x)).toList());
    }
    public static void main(String[] args) throws Exception {
        require(args.length == 1, "Supply exact Unicode 18 repository data directory.");
        Path dir = Path.of(args[0]);
        var unicode = UCharacter.getUnicodeVersion();
        var icu = VersionInfo.ICU_VERSION;
        require(unicode.getMajor()==18 && unicode.getMinor()==0 && unicode.getMilli()==0 && unicode.getMicro()==0,
                "Actual ICU4J Unicode profile mismatch: "+unicode);
        require(icu.getMajor()==79 && icu.getMinor()==1, "Actual ICU4J version mismatch: "+icu);
        List<String> normalization = read(dir.resolve("NormalizationTest.txt"),
          "25a50d816764b04abfb4a646d3eb2b2a803284c3873d9a06757b94fe4513dde3", 2863708, "# NormalizationTest-18.0.0.txt");
        List<String> grapheme = read(dir.resolve("GraphemeBreakTest.txt"),
          "b0cf047ee94485bbdc846de2b902f5f8a815f6b674f9d04223cddadd91c9df31", 137090, "# GraphemeBreakTest-18.0.0.txt");
        var forms = List.of(Normalizer2.getNFCInstance(), Normalizer2.getNFDInstance(),
                            Normalizer2.getNFKCInstance(), Normalizer2.getNFKDInstance());
        String[] names = {"NFC","NFD","NFKC","NFKD"};
        // Official five-column UAX#15 expectations; all 20 assertions per published row.
        int[][] expected = {{1,1,1,3,3},{2,2,2,4,4},{3,3,3,3,3},{4,4,4,4,4}};
        int normRows=0, normChecks=0, normFailures=0;
        for(int i=1;i<normalization.size();i++) {
            String line=payload(normalization.get(i));
            if(line.isEmpty()||line.matches("@Part[0-5]")) continue;
            String[] fields=line.split(";",-1);
            require(fields.length==6 && fields[5].strip().isEmpty(), "Malformed normalization line "+(i+1));
            String[] columns=Arrays.stream(fields,0,5).map(Unicode18Icu4j::decode).toArray(String[]::new);
            normRows++;
            for(int form=0;form<4;form++) for(int col=0;col<5;col++) {
                String actual=forms.get(form).normalize(columns[col]);
                String wanted=columns[expected[form][col]];
                normChecks++;
                if(!actual.equals(wanted)) {
                    normFailures++;
                    if(normFailures<=20) System.err.printf("Normalization line %d %s column %d expected %s got %s%n",i+1,names[form],col+1,hex(wanted),hex(actual));
                }
            }
        }
        require(normRows==20171 && normChecks==403420,"Unexpected normalization row/check count");
        int graphemeRows=0, graphemeFailures=0;
        var it = BreakIterator.getCharacterInstance(ULocale.ROOT);
        for(int i=1;i<grapheme.size();i++) {
            String line=payload(grapheme.get(i));
            if(line.isEmpty()) continue;
            String[] tokens=line.split("\\s+");
            require(tokens.length>=3 && tokens.length%2==1 && tokens[0].equals("÷") && tokens[tokens.length-1].equals("÷"),
                    "Malformed grapheme line "+(i+1));
            List<Integer> wanted=new ArrayList<>(), actual=new ArrayList<>();
            StringBuilder input=new StringBuilder();
            // Expected boundaries mapped directly from corpus markers to UTF-16 offsets.
            for(int j=0;j<tokens.length;j++) {
                String token=tokens[j];
                if(j%2==0) {
                    require(token.equals("÷")||token.equals("×"),"Malformed grapheme marker line "+(i+1));
                    if(token.equals("÷")) wanted.add(input.length());
                } else input.appendCodePoint(scalar(token));
            }
            it.setText(input.toString());
            for(int p=it.first();p!=BreakIterator.DONE;p=it.next()) actual.add(p);
            graphemeRows++;
            if(!actual.equals(wanted)) {
                graphemeFailures++;
                if(graphemeFailures<=20) System.err.printf("Grapheme line %d expected %s got %s%n",i+1,wanted,actual);
            }
        }
        require(graphemeRows==853,"Unexpected grapheme row count");
        boolean pass=normFailures==0 && graphemeFailures==0;
        System.out.printf(Locale.ROOT,
          "{\"engine\":\"ICU4J\",\"icuVersion\":\"%s\",\"unicodeVersion\":\"%s\",\"segmentationLocale\":\"root\",\"normalizationRows\":%d,\"normalizationChecks\":%d,\"normalizationMismatches\":%d,\"graphemeRows\":%d,\"graphemeChecks\":%d,\"graphemeMismatches\":%d,\"pass\":%s}%n",
          icu,unicode,normRows,normChecks,normFailures,graphemeRows,graphemeRows,graphemeFailures,pass);
        if(!pass) System.exit(1);
    }
}
