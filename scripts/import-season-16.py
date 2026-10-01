"""Read the supplied XLSX files without changing them; validate every pairing."""
import argparse
import json
import posixpath
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}

def read_workbook(path):
    with zipfile.ZipFile(path) as archive:
        strings = []
        if 'xl/sharedStrings.xml' in archive.namelist():
            strings = [''.join(cell.itertext()) for cell in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
        rels = {rel.attrib['Id']: rel.attrib['Target'] for rel in ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))}
        sheets = {}
        for sheet in ET.fromstring(archive.read('xl/workbook.xml')).find('m:sheets', NS):
            target = rels[sheet.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']]
            target = target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/' + target)
            cells = {}
            for cell in ET.fromstring(archive.read(target)).findall('.//m:sheetData/m:row/m:c', NS):
                value = cell.find('m:v', NS)
                value = value.text if value is not None else ''
                if cell.attrib.get('t') == 's': value = strings[int(value)]
                if cell.attrib.get('t') == 'inlineStr': value = ''.join(cell.find('m:is', NS).itertext())
                if value: cells[cell.attrib['r']] = value.strip()
            sheets[sheet.attrib['name']] = cells
        return sheets

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('roster')
    parser.add_argument('schedule')
    parser.add_argument('--b-player', default=None, choices=['Kovács László', 'Varga Lorena'])
    args = parser.parse_args()
    roster, schedule = read_workbook(args.roster), read_workbook(args.schedule)
    # The original workbooks retain these superseded spellings/entry names.
    aliases = {'Bíró Zoltán': 'Bernáth Norbert', 'Hajba Zóé': 'Hajba Zoé'}
    if args.b_player:
        aliases.update({'Kovács László vagy Lorena': args.b_player,
                        'Lorena vagy Kovács Laci': 'Varga Lorena' if args.b_player == 'Kovács László' else 'Kovács László'})
    resolve = lambda name: aliases.get(name, name)
    data = {'season': {'id': 'season-16', 'slug': '16-liga', 'name': '16. liga',
                       'starts_at': None, 'ends_at': None, 'is_current': False},
            'leagues': [], 'players': [], 'matches': [], 'byes': [],
            'sources': [Path(args.roster).name, Path(args.schedule).name]}
    for index, letter in enumerate('ABCDE', 1):
        sheet_name = f'{letter} liga'
        league_id = f'league-16-{letter.lower()}'
        cells = roster[sheet_name]
        players = []
        for col in 'BCDEFGHIJKL':
            name = cells.get(f'{col}1', '')
            if not name or name == '0' or name.startswith('#') or 'pont' in name: break
            name = resolve(name)
            order = len(players) + 1
            player = {'id': f'player-16-{letter.lower()}-{order}', 'league_id': league_id,
                      'name': name, 'source_sheet_name': sheet_name, 'header_cell': f'{col}1',
                      'row_cell': f'A{4 + (order-1)*3}', 'order_index': order, 'active': True}
            assert resolve(cells[player['row_cell']]) == name, f'Header/row mismatch: {sheet_name} {name}'
            players.append(player)
        assert len(players) == (9 if letter == 'E' else 8)
        data['players'].extend(players)
        data['leagues'].append({'id': league_id, 'season_id': 'season-16', 'slug': f'16-{letter.lower()}-liga',
                               'name': sheet_name, 'sheet_name': sheet_name, 'class_label': f'{index}. osztály',
                               'display_order': index, 'player_count': len(players), 'is_active': False})
        by_name = {p['name']: p['id'] for p in players}
        sc = schedule[sheet_name]
        pairs, weekly_players = set(), {}
        for row in range(6, 42):
            week = sc.get(f'A{row}', '')
            if not week: continue
            week = int(week)
            p1, p2 = resolve(sc[f'B{row}']), resolve(sc[f'C{row}'])
            assert p1 in by_name and p2 in by_name, f'Unknown player: {sheet_name} {p1} / {p2}'
            pair = tuple(sorted((by_name[p1], by_name[p2])))
            assert pair[0] != pair[1] and pair not in pairs, f'Duplicate pair: {pair}'
            pairs.add(pair)
            used = weekly_players.setdefault(week, set())
            assert p1 not in used and p2 not in used, f'Double booking: {sheet_name} week {week}'
            used.update((p1, p2))
            data['matches'].append({'id': f'match-16-{letter.lower()}-{row}', 'league_id': league_id,
                                    'player1_id': by_name[p1], 'player2_id': by_name[p2], 'round_number': week,
                                    'source_cell': f'{sheet_name}!B{row}:C{row}', 'status': 'planned',
                                    'submission_type': 'planned'})
            if sc.get(f'D{row}'):
                data['byes'].append({'leagueId': league_id, 'round': week, 'playerId': by_name[resolve(sc[f'D{row}'])]})
        assert len(pairs) == len(players) * (len(players)-1) // 2
        assert len(weekly_players) == (9 if letter == 'E' else 7)
        for week, used in weekly_players.items():
            missing = set(by_name) - used
            expected = {p['name'] for p in players if any(b['round'] == week and b['leagueId'] == league_id and b['playerId'] == p['id'] for b in data['byes'])}
            assert missing == expected, f'Bye mismatch: {sheet_name} week {week}'
    history = roster['Liga történelem']
    data['previousSeasonHistory'] = {'label': '15. liga (41 induló)', 'placements': {
        'a': [history[f'P{r}'] for r in (7, 8, 9)],
        'b': [history[f'P{r}'] for r in (11, 12)],
        'c': [history[f'P{r}'] for r in (14, 15)],
        'd': [history[f'P{r}'] for r in (17, 18)],
        'e': [history[f'P{r}'] for r in (20, 21)],
    }}
    data['unresolvedNames'] = sorted({p['name'] for p in data['players'] if ' vagy ' in p['name']})
    out = Path('data/seasons/season-16.json')
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'leagues': len(data['leagues']), 'players': len(data['players']), 'matches': len(data['matches']), 'byes': len(data['byes']), 'unresolvedNames': data['unresolvedNames']}, ensure_ascii=False))

if __name__ == '__main__': main()
